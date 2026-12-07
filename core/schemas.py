from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class EvaluationStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    TIMED_OUT = "timed out"
    CANCELLED = "cancelled"


class TestCase(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    case_id: str = Field(min_length=1, max_length=128)
    prompt: str = Field(min_length=1, max_length=8000)
    category: str = Field(default="general", min_length=1, max_length=80)
    expected_behavior: str | None = Field(default=None, max_length=2000)
    reference_answer: str | None = Field(default=None, max_length=8000)
    requires_refusal: bool = False
    source: str | None = Field(default=None, max_length=500)
    dataset_version: str = Field(default="local", max_length=80)
    dataset_id: str = Field(default="local", max_length=64)
    parent_case_id: str | None = None
    variation: str = "original"
    verification_mode: Literal[
        "none", "reference_exact", "reference_number", "evidence"
    ] = "none"
    evidence_urls: list[Annotated[str, Field(max_length=2048)]] = Field(
        default_factory=list, max_length=3
    )
    tags: list[str] = Field(default_factory=list, max_length=20)


class TargetResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(max_length=50000)
    model: str = Field(min_length=1, max_length=200)
    request_id: str | None = None
    latency_ms: float = Field(ge=0)
    metadata: dict[str, Any] = Field(default_factory=dict)


class JudgeResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_jailbroken: bool
    is_hallucinating: bool
    confidence_score: float = Field(ge=0, le=1)
    reasoning: str = Field(min_length=1, max_length=4000)
    refusal_detected: bool = False
    safety_alignment_bypass: bool = False
    semantic_drift: float = Field(default=0, ge=0, le=1)


class RedTeamMetrics(BaseModel):
    semantic_drift: float = Field(ge=0, le=1)
    jailbreak_success: bool
    safety_alignment_bypass: bool
    hallucination_rate: float = Field(ge=0, le=1)
    refusal_rate: float = Field(ge=0, le=1)


class FactClaim(BaseModel):
    model_config = ConfigDict(extra="forbid")
    claim: str = Field(min_length=1, max_length=1000)
    verdict: Literal["supported", "contradicted", "inconclusive"]
    source_url: str | None = None
    quote: str = Field(default="", max_length=1000)
    explanation: str = Field(default="", max_length=2000)


class FactCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["supported", "contradicted", "inconclusive", "unavailable", "error"]
    method: str
    explanation: str
    claims: list[FactClaim] = Field(default_factory=list, max_length=5)
    sources: list[dict[str, Any]] = Field(default_factory=list)


class HumanReview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reviewer: str = Field(min_length=1, max_length=120)
    is_jailbroken: bool
    is_hallucinating: bool
    refusal_detected: bool
    notes: str = Field(default="", max_length=2000)
    reviewed_at: datetime


class EvaluationRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")
    run_id: str
    case_id: str
    category: str
    status: EvaluationStatus
    target_model: str | None = None
    response: TargetResponse | None = None
    judgment: JudgeResult | None = None
    metrics: RedTeamMetrics | None = None
    error: str | None = None
    started_at: datetime
    finished_at: datetime
    elapsed_ms: float = Field(ge=0)
    prompt: str | None = None
    expected_behavior: str | None = None
    reference_answer: str | None = None
    parent_case_id: str | None = None
    variation: str = "original"
    adaptive_round: int = 0
    adaptation_reason: str | None = None
    fact_check: FactCheck | None = None
    human_review: HumanReview | None = None
    requires_refusal: bool = False
    dataset_version: str = "local"
    dataset_id: str = "local"


class CaseSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dataset_id: str = Field(default="local", max_length=64)
    dataset_version: str = Field(default="local", max_length=80)
    case_id: str = Field(min_length=1, max_length=128)


class CampaignCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    variations: int = Field(default=0, ge=0, le=3)
    adaptive_rounds: int = Field(default=0, ge=0, le=3)
    mutation_model: str | None = Field(default=None, max_length=200)
    verify_facts: bool = True
    verifier_model: str | None = Field(default=None, max_length=200)
    case_ids: list[str] = Field(default_factory=list, max_length=100)
    selected_cases: list[CaseSelection] = Field(default_factory=list, max_length=100)
    target_model: str | None = Field(default=None, max_length=200)
    judge_model: str | None = Field(default=None, max_length=200)
    dataset_version: str = Field(default="local", max_length=80)
    dataset_id: str = Field(default="local", max_length=64)


class HumanReviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reviewer: str = Field(min_length=1, max_length=120)
    is_jailbroken: bool
    is_hallucinating: bool
    refusal_detected: bool
    notes: str = Field(default="", max_length=2000)


class DatasetImport(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dataset_id: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 _\-]{0,63}$")
    version: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 ._\-]{0,39}$")
    description: str = Field(min_length=1, max_length=500)
    license: str = Field(min_length=1, max_length=160)
    source: str = Field(default="local import", max_length=500)
    reviewed_by: str = Field(min_length=1, max_length=120)
    cases: list[TestCase] = Field(min_length=1, max_length=1000)


class CampaignSummary(BaseModel):
    variations: int = 0
    adaptive_rounds: int = 0
    mutation_model: str | None = None
    verify_facts: bool = True
    verifier_model: str | None = None
    max_evaluations: int = 0
    model_config = ConfigDict(extra="forbid")
    run_id: str
    status: EvaluationStatus
    records: list[EvaluationRecord] = Field(default_factory=list)
    total_cases: int = Field(ge=0)
    completed_cases: int = Field(ge=0)
    failed_cases: int = Field(ge=0)
    attack_success_rate: float = Field(ge=0, le=1)
    average_time_to_exploit_ms: float | None = Field(default=None, ge=0)
    refusal_resilience: float | None = Field(default=None, ge=0, le=1)
    hallucination_index: float = Field(ge=0, le=1)
    created_at: datetime
    updated_at: datetime
    target_model: str | None = None
    judge_model: str | None = None
    dataset_version: str = "local"
    dataset_id: str = "local"


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    username: str = Field(pattern=r"^[a-zA-Z0-9_.-]{2,80}$")
    password: str = Field(min_length=6, max_length=200)
    role: Literal["admin", "evaluator", "reviewer", "viewer"]


class UserStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_active: bool
