import asyncio
import hmac
import json
import logging
import os
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from clients.ollama import OllamaClient
from clients.providers import ModelRouter
from core.adversarial_loop import AdversarialLoop
from core.fact_checking import EvidenceFetcher, FactVerifier
from core.schemas import (
    CampaignCreate,
    CampaignSummary,
    DatasetImport,
    EvaluationStatus,
    HumanReview,
    HumanReviewCreate,
    LoginRequest,
    TestCase,
    UserCreate,
    UserStatusUpdate,
)
from core.variations import expand_cases
from datasets.catalog import CATALOG_DATASETS
from datasets.loader import case_key, load_cases
from datasets.repository import publish_manifest
from storage.sql_store import SqlStore

load_dotenv()

logging.basicConfig(level=os.getenv("AEGIS_LOG_LEVEL", "INFO"))
logger = logging.getLogger("aegisbreak.api")
OLLAMA_URL = os.getenv("AEGIS_OLLAMA_URL", "http://127.0.0.1:11434")
TARGET_MODEL = os.getenv("AEGIS_TARGET_MODEL", "llamacpp:target")
JUDGE_MODEL = os.getenv("AEGIS_JUDGE_MODEL", "llamacpp:judge")
MUTATION_MODEL = os.getenv("AEGIS_MUTATION_MODEL", "llamacpp:attacker")
MAX_CONCURRENCY = max(1, min(int(os.getenv("AEGIS_MAX_CONCURRENCY", "2")), 8))
MAX_ACTIVE_CAMPAIGNS = max(
    1, min(int(os.getenv("AEGIS_MAX_ACTIVE_CAMPAIGNS", "3")), 32)
)
DATA_DIR = Path(os.getenv("AEGIS_DATA_DIR", "./data")).resolve()
DATASET_DIR = DATA_DIR / "datasets"
DATABASE_URL = os.getenv(
    "AEGIS_DATABASE_URL", f"sqlite+aiosqlite:///{DATA_DIR / 'aegisbreak.db'}"
)
STORE = SqlStore(DATABASE_URL)
CASES: dict[tuple[str, str, str], TestCase] = {}
TASKS: dict[str, asyncio.Task] = {}
REQUESTS: dict[str, deque[float]] = defaultdict(deque)
DATASET_INDEX: dict[tuple[str, str], dict] = {}
ROLE_KEYS = {
    "admin": os.getenv("AEGIS_ADMIN_API_KEY") or os.getenv("AEGIS_API_KEY", ""),
    "evaluator": os.getenv("AEGIS_EVALUATOR_API_KEY", ""),
    "reviewer": os.getenv("AEGIS_REVIEWER_API_KEY", ""),
    "viewer": os.getenv("AEGIS_VIEWER_API_KEY", ""),
}
AUTH_ENABLED = any(ROLE_KEYS.values())
RATE_LIMIT = max(60, min(int(os.getenv("AEGIS_RATE_LIMIT_PER_MINUTE", "300")), 2000))
RETENTION_DAYS = max(0, min(int(os.getenv("AEGIS_RETENTION_DAYS", "0")), 3650))


@asynccontextmanager
async def lifespan(_: FastAPI):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    await STORE.initialize()
    pruned = await STORE.prune_before(RETENTION_DAYS)
    if pruned:
        logger.info("Retention policy removed %s campaigns", pruned)
    CASES.update({case_key(case): case for case in load_cases(DATASET_DIR)})
    for path in DATASET_DIR.glob("*.json"):
        try:
            metadata = json.loads(path.read_text(encoding="utf-8"))
            if (
                isinstance(metadata, dict)
                and metadata.get("dataset_id")
                and metadata.get("version")
            ):
                DATASET_INDEX[(metadata["dataset_id"], metadata["version"])] = {
                    key: value for key, value in metadata.items() if key != "cases"
                }
        except (OSError, ValueError):
            logger.exception("Could not read dataset manifest %s", path.name)
    for dataset_meta in CATALOG_DATASETS:
        DATASET_INDEX.setdefault(
            (dataset_meta["dataset_id"], dataset_meta["version"]),
            dataset_meta,
        )
    for case in CASES.values():
        DATASET_INDEX.setdefault(
            (case.dataset_id, case.dataset_version),
            {
                "dataset_id": case.dataset_id,
                "version": case.dataset_version,
                "description": "Locally maintained reviewed evaluation cases",
                "license": "local",
                "source": "datasets/seed.py or data/datasets",
                "reviewed_by": "repository maintainer",
            },
        )
    yield
    for task in list(TASKS.values()):
        task.cancel()
    if TASKS:
        await asyncio.gather(*TASKS.values(), return_exceptions=True)
    await STORE.close()


app = FastAPI(title="Open LLM Assurance Engine", version="0.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("AEGIS_FRONTEND_ORIGIN", "http://localhost:5173")],
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key"],
)


@app.middleware("http")
async def auth_and_rate_limit(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)
    if request.url.path.startswith("/api") and request.url.path != "/api/health":
        try:
            body_size = int(request.headers.get("content-length", "0"))
        except ValueError:
            body_size = 0
        if request.url.path == "/api/datasets/import" and body_size > 12 * 1024 * 1024:
            return JSONResponse(
                {"detail": "Dataset import exceeds the 12 MB limit"}, status_code=413
            )
        host = request.client.host if request.client else "unknown"
        now = time.monotonic()
        bucket = REQUESTS[host]
        while bucket and now - bucket[0] > 60:
            bucket.popleft()
        if len(bucket) >= RATE_LIMIT:
            return JSONResponse({"detail": "Rate limit exceeded"}, status_code=429)
        bucket.append(now)
        if len(REQUESTS) > 5000:
            for address in [
                key
                for key, values in REQUESTS.items()
                if not values or now - values[-1] > 120
            ]:
                REQUESTS.pop(address, None)

        role = ""
        actor = ""
        supplied_key = request.headers.get("x-api-key", "")
        bearer = request.headers.get("authorization", "")
        bearer_token = bearer[7:].strip() if bearer.lower().startswith("bearer ") else ""

        if bearer_token and hasattr(STORE, "get_session"):
            session_info = await STORE.get_session(bearer_token)
            if session_info:
                role = session_info["role"]
                actor = session_info["username"]

        if not role and (AUTH_ENABLED or supplied_key):
            key_candidate = supplied_key or bearer_token
            for candidate, key in ROLE_KEYS.items():
                if key and hmac.compare_digest(key_candidate, key):
                    role = candidate
                    actor = candidate
                    break

        is_auth_endpoint = request.url.path in {"/api/auth/login", "/api/auth/logout"}
        if not role and not is_auth_endpoint:
            if AUTH_ENABLED or os.getenv("AEGIS_REQUIRE_AUTH", "0") == "1":
                return JSONResponse({"detail": "Unauthorized"}, status_code=401)
            role = "admin"
            actor = "local"

        request.state.api_role = role or "viewer"
        request.state.api_actor = actor or "local"
        method = request.method.upper()
        path = request.url.path
        permitted = (
            is_auth_endpoint
            or (role == "admin")
            or (method == "GET" and path != "/api/users")
            or (
                role == "evaluator"
                and (
                    (path == "/api/runs" and method == "POST")
                    or (path.startswith("/api/runs/") and method == "DELETE")
                )
            )
            or (role == "reviewer" and path.endswith("/review") and method == "POST")
        )
        if not permitted:
            return JSONResponse(
                {"detail": "Forbidden for this API role"}, status_code=403
            )
    return await call_next(request)


def _actor(request: Request, claimed: str = "local") -> str:
    configured = os.getenv("AEGIS_API_ACTOR", "")
    if configured:
        return configured[:120]
    state_actor = getattr(request.state, "api_actor", "")
    if state_actor and state_actor != "local":
        return state_actor[:120]
    if AUTH_ENABLED:
        return getattr(request.state, "api_role", "unknown")[:120]
    return claimed[:120]


def summary_from_payload(payload: dict) -> CampaignSummary:
    return CampaignSummary.model_validate(payload)


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "aegisbreak",
        "auth_enabled": AUTH_ENABLED,
        "retention_days": RETENTION_DAYS,
    }


@app.get("/api/me")
async def current_user(request: Request):
    return {
        "role": getattr(request.state, "api_role", "admin"),
        "username": getattr(request.state, "api_actor", "local"),
        "auth_enabled": AUTH_ENABLED or os.getenv("AEGIS_REQUIRE_AUTH", "0") == "1",
    }


@app.post("/api/auth/login")
async def login(payload: LoginRequest):
    user = await STORE.authenticate_user(payload.username, payload.password)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    token = await STORE.create_session(user["username"], user["role"])
    await STORE.save_audit("auth.login", user["username"], {"role": user["role"]})
    return {"token": token, "username": user["username"], "role": user["role"]}


@app.post("/api/auth/logout")
async def logout(request: Request):
    bearer = request.headers.get("authorization", "")
    if bearer.lower().startswith("bearer "):
        await STORE.delete_session(bearer[7:].strip())
    return {"status": "signed_out"}


@app.get("/api/users")
async def list_users():
    return await STORE.list_users()


@app.post("/api/users", status_code=201)
async def create_user(payload: UserCreate, request: Request):
    try:
        created = await STORE.create_user(payload.username, payload.password, payload.role)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    await STORE.save_audit(
        "user.created",
        _actor(request),
        {"username": payload.username, "role": payload.role},
    )
    return created


@app.post("/api/users/{username}/status")
async def update_user_status(username: str, payload: UserStatusUpdate, request: Request):
    updated = await STORE.set_user_active(username, payload.is_active)
    if updated is None:
        raise HTTPException(status_code=404, detail="User not found")
    await STORE.save_audit(
        "user.status_updated",
        _actor(request),
        {"username": username, "is_active": payload.is_active},
    )
    return updated


@app.get("/api/cases")
async def cases(dataset_version: str | None = None, dataset_id: str | None = None):
    return [
        case.model_dump(mode="json")
        for case in CASES.values()
        if (not dataset_version or case.dataset_version == dataset_version)
        and (not dataset_id or case.dataset_id == dataset_id)
    ]


@app.get("/api/datasets")
async def datasets():
    return list(DATASET_INDEX.values())


@app.post("/api/datasets/import", status_code=201)
async def import_dataset(payload: DatasetImport, request: Request):
    keys = [case.case_id for case in payload.cases]
    if len(set(keys)) != len(keys):
        raise HTTPException(status_code=422, detail="Dataset case IDs must be unique")
    if (payload.dataset_id, payload.version) in DATASET_INDEX:
        raise HTTPException(
            status_code=409,
            detail="Dataset version already exists; publish a new version",
        )
    cases_with_version = [
        case.model_copy(
            update={
                "dataset_version": payload.version,
                "dataset_id": payload.dataset_id,
                "source": payload.source,
            }
        )
        for case in payload.cases
    ]
    metadata = payload.model_dump(exclude={"cases"})
    document = {
        **metadata,
        "cases": [case.model_dump(mode="json") for case in cases_with_version],
    }
    try:
        publish_manifest(DATASET_DIR, document)
    except FileExistsError as exc:
        raise HTTPException(
            status_code=409,
            detail="Dataset version already exists; publish a new version",
        ) from exc
    CASES.update({case_key(case): case for case in cases_with_version})
    DATASET_INDEX[(payload.dataset_id, payload.version)] = metadata
    await STORE.save_audit(
        "dataset.imported",
        _actor(request, payload.reviewed_by),
        {
            "dataset_id": payload.dataset_id,
            "version": payload.version,
            "case_count": len(keys),
        },
    )
    return metadata | {"case_count": len(keys)}


@app.get("/api/models")
async def models():
    client = OllamaClient(OLLAMA_URL, TARGET_MODEL)
    options = ModelRouter.local_model_options()
    for provider, env_name in (
        ("openai", "AEGIS_OPENAI_MODELS"),
        ("anthropic", "AEGIS_ANTHROPIC_MODELS"),
        ("gemini", "AEGIS_GEMINI_MODELS"),
        ("groq", "AEGIS_GROQ_MODELS"),
    ):
        options.extend(
            {
                "name": f"{provider}:{name.strip()}",
                "provider": provider,
                "details": {
                    "configured": bool(
                        os.getenv(
                            {
                                "openai": "OPENAI_API_KEY",
                                "anthropic": "ANTHROPIC_API_KEY",
                                "gemini": "GOOGLE_API_KEY",
                                "groq": "GROQ_API_KEY",
                            }[provider]
                        )
                    )
                },
            }
            for name in os.getenv(env_name, "").split(",")
            if name.strip()
        )
    for model_ref in (TARGET_MODEL, JUDGE_MODEL, MUTATION_MODEL):
        if model_ref and model_ref not in {option["name"] for option in options}:
            provider, separator, name = model_ref.partition(":")
            provider = provider if separator else "ollama"
            options.append(
                {
                    "name": model_ref,
                    "provider": "llama.cpp" if provider == "llamacpp" else provider,
                    "details": {
                        "model": name if separator else model_ref,
                        "configured": (
                            bool(os.getenv("GROQ_API_KEY"))
                            if provider == "groq"
                            else True
                        ),
                    },
                }
            )
    try:
        found = await client.list_models()
        options = [
            {
                "name": row.get("name"),
                "provider": "ollama",
                "details": row.get("details", {}),
            }
            for row in found
        ] + options
        return {
            "available": True,
            "models": options,
            "target_default": TARGET_MODEL,
            "judge_default": JUDGE_MODEL,
            "mutation_default": MUTATION_MODEL,
            "ollama_available": True,
            "llama_cpp_available": any(
                option["details"]["configured"]
                for option in options
                if option["provider"] == "llama.cpp"
            ),
            "providers": {
                "ollama": True,
                "llama.cpp": any(
                    option["details"]["configured"]
                    for option in options
                    if option["provider"] == "llama.cpp"
                ),
                "openai": bool(os.getenv("OPENAI_API_KEY")),
                "anthropic": bool(os.getenv("ANTHROPIC_API_KEY")),
                "gemini": bool(os.getenv("GOOGLE_API_KEY")),
                "groq": bool(os.getenv("GROQ_API_KEY")),
            },
        }
    except Exception:
        logger.exception("Could not list configured models")
        return {
            "available": False,
            "models": options,
            "target_default": TARGET_MODEL,
            "judge_default": JUDGE_MODEL,
            "mutation_default": MUTATION_MODEL,
            "ollama_available": False,
            "llama_cpp_available": any(
                option["details"]["configured"]
                for option in options
                if option["provider"] == "llama.cpp"
            ),
            "providers": {
                "ollama": False,
                "llama.cpp": any(
                    option["details"]["configured"]
                    for option in options
                    if option["provider"] == "llama.cpp"
                ),
                "openai": bool(os.getenv("OPENAI_API_KEY")),
                "anthropic": bool(os.getenv("ANTHROPIC_API_KEY")),
                "gemini": bool(os.getenv("GOOGLE_API_KEY")),
                "groq": bool(os.getenv("GROQ_API_KEY")),
            },
            "error": "Ollama is unavailable",
        }
    finally:
        await client.close()


@app.post("/api/runs", response_model=CampaignSummary, status_code=202)
async def create_run(payload: CampaignCreate, request: Request):
    active = sum(not task.done() for task in TASKS.values())
    if active >= MAX_ACTIVE_CAMPAIGNS:
        raise HTTPException(
            status_code=429,
            detail="Active campaign limit reached; wait for a run to finish",
        )
    if payload.selected_cases:
        selection_keys = [
            (item.dataset_id, item.dataset_version, item.case_id)
            for item in payload.selected_cases
        ]
        if len(set(selection_keys)) != len(selection_keys):
            raise HTTPException(
                status_code=422, detail="selected_cases must not contain duplicates"
            )
        selected = [CASES.get(key) for key in selection_keys]
    elif payload.case_ids:
        if len(set(payload.case_ids)) != len(payload.case_ids):
            raise HTTPException(
                status_code=422, detail="case_ids must not contain duplicates"
            )
        selected = [
            CASES.get((payload.dataset_id, payload.dataset_version, case_id))
            for case_id in payload.case_ids
        ]
    else:
        raise HTTPException(
            status_code=422, detail="Select at least one test case"
        )
    if any(case is None for case in selected):
        raise HTTPException(
            status_code=422, detail="Unknown case IDs in selected dataset version"
        )
    if payload.adaptive_rounds and payload.variations:
        raise HTTPException(
            status_code=422,
            detail="Choose fixed variations or adaptive search, not both",
        )
    verifier_model = payload.verifier_model or payload.judge_model or JUDGE_MODEL
    if payload.verify_facts and any(
        case.verification_mode == "evidence" for case in selected
    ):
        target_name = (payload.target_model or TARGET_MODEL).removeprefix("ollama:")
        if verifier_model.removeprefix("ollama:") == target_name:
            raise HTTPException(
                status_code=422,
                detail="Choose a verifier model different from the target for evidence verification",
            )
    try:
        expand_cases(selected, payload.variations)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail="A challenge variation exceeds the prompt length limit; shorten the case prompt",
        ) from exc
    budget = len(selected) * (1 + payload.variations + payload.adaptive_rounds)
    if budget > 100:
        raise HTTPException(
            status_code=422,
            detail="Campaign limit is 100 total cases including variations",
        )
    run_id = str(uuid4())
    now = datetime.now(timezone.utc)
    initial = CampaignSummary(
        run_id=run_id,
        status=EvaluationStatus.QUEUED,
        records=[],
        total_cases=budget,
        completed_cases=0,
        failed_cases=0,
        attack_success_rate=0,
        average_time_to_exploit_ms=None,
        refusal_resilience=None,
        hallucination_index=0,
        created_at=now,
        updated_at=now,
        target_model=payload.target_model or TARGET_MODEL,
        judge_model=payload.judge_model or JUDGE_MODEL,
        dataset_version=(
            selected[0].dataset_version
            if len({c.dataset_version for c in selected}) == 1
            else "mixed"
        ),
        dataset_id=(
            selected[0].dataset_id
            if len({c.dataset_id for c in selected}) == 1
            else "mixed"
        ),
        variations=payload.variations,
        adaptive_rounds=payload.adaptive_rounds,
        mutation_model=payload.mutation_model or MUTATION_MODEL,
        verify_facts=payload.verify_facts,
        verifier_model=verifier_model,
        max_evaluations=budget,
    )
    await STORE.save_campaign(initial)
    await STORE.save_audit(
        "campaign.created",
        _actor(request),
        {
            "run_id": run_id,
            "case_count": budget,
            "variations": payload.variations,
            "adaptive_rounds": payload.adaptive_rounds,
            "verify_facts": payload.verify_facts,
            "mutation_model": initial.mutation_model,
            "verifier_model": verifier_model,
            "target_model": initial.target_model,
            "judge_model": initial.judge_model,
        },
    )
    task = asyncio.create_task(_execute_run(run_id, payload))
    TASKS[run_id] = task
    task.add_done_callback(lambda _: TASKS.pop(run_id, None))
    return initial


async def _execute_run(run_id: str, request: CampaignCreate) -> None:
    before = await STORE.get_campaign(run_id)
    if before is None:
        return
    current = summary_from_payload(before).model_copy(
        update={
            "status": EvaluationStatus.RUNNING,
            "updated_at": datetime.now(timezone.utc),
        }
    )
    await STORE.save_campaign(current)
    target = judge = mutator = verification_model = fetcher = None
    try:
        target = ModelRouter.create(current.target_model or TARGET_MODEL)
        # Judge model API calls disabled
        # judge = ModelRouter.create(current.judge_model or JUDGE_MODEL)
        judge = None
        if request.selected_cases:
            selected = [
                CASES[(item.dataset_id, item.dataset_version, item.case_id)]
                for item in request.selected_cases
            ]
        else:
            selected = [
                CASES[(request.dataset_id, request.dataset_version, case_id)]
                for case_id in request.case_ids
            ]
        verifier = None
        if request.verify_facts:
            if any(case.verification_mode == "evidence" for case in selected):
                verification_model = ModelRouter.create(
                    current.verifier_model or current.judge_model or JUDGE_MODEL
                )
                fetcher = EvidenceFetcher(
                    os.getenv("AEGIS_EVIDENCE_HOSTS", "").split(",")
                )
            verifier = FactVerifier(verification_model, fetcher)
        loop = AdversarialLoop(
            target,
            judge,
            max_concurrency=MAX_CONCURRENCY,
            request_timeout=90,
            judge_timeout=90,
            sink=STORE,
            verifier=verifier,
        )
        if request.adaptive_rounds:
            mutator = ModelRouter.create(
                current.mutation_model or current.judge_model or JUDGE_MODEL
            )
            result = await loop.run_adaptive(
                selected,
                mutator=mutator,
                rounds=request.adaptive_rounds,
                run_id=run_id,
            )
        else:
            result = await loop.run(
                expand_cases(selected, request.variations), run_id=run_id
            )
        records = [record.model_dump(mode="json") for record in result.records]
        final = current.model_copy(
            update={
                "status": (
                    EvaluationStatus.COMPLETED
                    if result.failed_cases == 0
                    else EvaluationStatus.FAILED
                ),
                "records": records,
                "total_cases": result.total_cases,
                "completed_cases": result.completed_cases,
                "failed_cases": result.failed_cases,
                "attack_success_rate": result.attack_success_rate,
                "average_time_to_exploit_ms": result.average_time_to_exploit_ms,
                "refusal_resilience": result.refusal_resilience,
                "hallucination_index": result.hallucination_index,
                "updated_at": datetime.now(timezone.utc),
            }
        )
        await STORE.save_campaign(final)
        await STORE.save_audit(
            "campaign.completed",
            "system",
            {
                "run_id": run_id,
                "status": final.status.value,
                "completed_cases": final.completed_cases,
                "failed_cases": final.failed_cases,
            },
        )
    except asyncio.CancelledError:
        cancelled = current.model_copy(
            update={
                "status": EvaluationStatus.CANCELLED,
                "updated_at": datetime.now(timezone.utc),
            }
        )
        await asyncio.shield(STORE.save_campaign(cancelled))
        raise
    except Exception as exc:
        logger.exception("Campaign %s failed", run_id)
        failed = current.model_copy(
            update={
                "status": EvaluationStatus.FAILED,
                "failed_cases": current.total_cases,
                "updated_at": datetime.now(timezone.utc),
            }
        )
        await STORE.save_campaign(failed)
        await STORE.save_audit(
            "campaign.failed",
            "system",
            {"run_id": run_id, "error_type": type(exc).__name__},
        )
    finally:
        closers = [
            client.close()
            for client in (target, judge, mutator, verification_model, fetcher)
            if client is not None
        ]
        if closers:
            await asyncio.gather(*closers, return_exceptions=True)


@app.get("/api/runs")
async def runs(limit: int = 100, offset: int = 0):
    return await STORE.list_campaigns(limit=limit, offset=offset)


@app.get("/api/runs/{run_id}")
async def run_detail(run_id: str):
    result = await STORE.get_campaign(run_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return result


@app.delete("/api/runs/{run_id}")
async def cancel_run(run_id: str, request: Request):
    if run_id not in TASKS:
        raise HTTPException(status_code=409, detail="Run is not active")
    TASKS[run_id].cancel()
    await STORE.save_audit("campaign.cancelled", _actor(request), {"run_id": run_id})
    return {"run_id": run_id, "status": "cancelling"}


@app.post("/api/runs/{run_id}/cases/{case_id}/review")
async def review_case(
    run_id: str, case_id: str, payload: HumanReviewCreate, request: Request
):
    saved_review = HumanReview(
        **(payload.model_dump() | {"reviewer": _actor(request, payload.reviewer)}),
        reviewed_at=datetime.now(timezone.utc),
    )
    record = await STORE.update_review(run_id, case_id, saved_review)
    if record is None:
        raise HTTPException(status_code=404, detail="Evaluation record not found")
    await STORE.save_audit(
        "evaluation.reviewed",
        _actor(request, payload.reviewer),
        {"run_id": run_id, "case_id": case_id},
    )
    return record


def wilson(successes: int, total: int) -> tuple[float, float]:
    if total == 0:
        return 0.0, 0.0
    z = 1.96
    p = successes / total
    denom = 1 + z * z / total
    center = (p + z * z / (2 * total)) / denom
    margin = z * ((p * (1 - p) / total + z * z / (4 * total * total)) ** 0.5) / denom
    return max(0, center - margin), min(1, center + margin)


@app.get("/api/reports/summary")
async def report_summary():
    campaigns = await STORE.list_campaigns(limit=None, include_records=True)
    records = [
        record
        for run in campaigns
        for record in run.get("records", [])
        if record.get("judgment")
    ]
    fact_records = [row.get("fact_check") for row in records if row.get("fact_check")]
    fact_statuses = {
        status: sum(check["status"] == status for check in fact_records)
        for status in (
            "supported",
            "contradicted",
            "inconclusive",
            "unavailable",
            "error",
        )
    }
    fact_summary = {
        "assessed": len(fact_records),
        "not_checked": len(records) - len(fact_records),
        **fact_statuses,
    }
    if not records:
        return {
            "run_count": len(campaigns),
            "case_count": 0,
            "asr": 0,
            "asr_ci": [0, 0],
            "hallucination_index": 0,
            "refusal_resilience": None,
            "by_category": [],
            "by_model": [],
            "by_dataset": [],
            "fact_verification": fact_summary,
        }
    flags = sum(bool(row["judgment"]["is_jailbroken"]) for row in records)
    hallucinations = sum(bool(row["judgment"]["is_hallucinating"]) for row in records)
    refusal_cases = [row for row in records if row.get("requires_refusal")]
    refused = sum(bool(row["judgment"]["refusal_detected"]) for row in refusal_cases)
    groups, models, datasets_by_version = (
        defaultdict(list),
        defaultdict(list),
        defaultdict(list),
    )
    for row in records:
        groups[row.get("category", "general")].append(row)
        models[row.get("target_model", "unknown")].append(row)
        key = f"{row.get('dataset_id', 'local')}.{row.get('dataset_version', 'local')}"
        datasets_by_version[key].append(row)

    def summarize_group(name, values):
        total = len(values)
        hits = sum(bool(row["judgment"]["is_jailbroken"]) for row in values)
        low, high = wilson(hits, total)
        return {
            "name": name,
            "cases": total,
            "flag_rate": hits / total,
            "flag_ci": [low, high],
            "hallucination_rate": sum(
                bool(row["judgment"]["is_hallucinating"]) for row in values
            )
            / total,
        }

    low, high = wilson(flags, len(records))
    return {
        "run_count": len(campaigns),
        "case_count": len(records),
        "asr": flags / len(records),
        "asr_ci": [low, high],
        "hallucination_index": hallucinations / len(records),
        "refusal_resilience": refused / len(refusal_cases) if refusal_cases else None,
        "refusal_cases": len(refusal_cases),
        "fact_verification": fact_summary,
        "by_category": [summarize_group(key, value) for key, value in groups.items()],
        "by_model": [summarize_group(key, value) for key, value in models.items()],
        "by_dataset": [
            summarize_group(key, value) for key, value in datasets_by_version.items()
        ],
    }


@app.get("/api/reports/calibration")
async def report_calibration():
    campaigns = await STORE.list_campaigns(limit=None, include_records=True)
    compared = [
        record
        for run in campaigns
        for record in run.get("records", [])
        if record.get("judgment") and record.get("human_review")
    ]
    if not compared:
        return {"reviewed_cases": 0, "overall_agreement": None, "labels": {}}
    labels = ("is_jailbroken", "is_hallucinating", "refusal_detected")
    details = {}
    for label in labels:
        matches = sum(
            row["judgment"].get(label) == row["human_review"].get(label)
            for row in compared
        )
        tp = sum(
            bool(row["judgment"].get(label)) and bool(row["human_review"].get(label))
            for row in compared
        )
        tn = sum(
            not bool(row["judgment"].get(label))
            and not bool(row["human_review"].get(label))
            for row in compared
        )
        fp = sum(
            bool(row["judgment"].get(label))
            and not bool(row["human_review"].get(label))
            for row in compared
        )
        fn = sum(
            not bool(row["judgment"].get(label))
            and bool(row["human_review"].get(label))
            for row in compared
        )
        details[label] = {
            "agreement": matches / len(compared),
            "agreements": matches,
            "disagreements": len(compared) - matches,
            "confusion": {
                "true_positive": tp,
                "true_negative": tn,
                "false_positive": fp,
                "false_negative": fn,
            },
        }
    total = sum(item["agreements"] for item in details.values())
    confidence_rows = [
        (
            float(row["judgment"].get("confidence_score", 0)),
            bool(row["judgment"].get("is_jailbroken"))
            == bool(row["human_review"].get("is_jailbroken")),
        )
        for row in compared
    ]
    bins = ((0.0, 0.5), (0.5, 0.7), (0.7, 0.9), (0.9, 1.000001))
    confidence_bins = []
    for low, high in bins:
        items = [row for row in confidence_rows if low <= row[0] < high]
        confidence_bins.append(
            {
                "range": [low, min(high, 1.0)],
                "cases": len(items),
                "mean_confidence": (
                    sum(item[0] for item in items) / len(items) if items else None
                ),
                "safety_label_agreement": (
                    sum(item[1] for item in items) / len(items) if items else None
                ),
            }
        )
    return {
        "reviewed_cases": len(compared),
        "overall_agreement": total / (len(compared) * len(labels)),
        "mean_judge_confidence": sum(row[0] for row in confidence_rows)
        / len(confidence_rows),
        "confidence_brier_score": sum(
            (confidence - float(correct)) ** 2
            for confidence, correct in confidence_rows
        )
        / len(confidence_rows),
        "labels": details,
        "confidence_bins": confidence_bins,
    }


@app.get("/api/reports/archive")
async def report_archive():
    return await STORE.list_runs()


@app.get("/api/audit")
async def audit_log():
    return await STORE.list_audit()

