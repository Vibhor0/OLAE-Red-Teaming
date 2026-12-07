# Open LLM Assurance Engine

A local-first model assurance workspace for reviewed safety and reliability cases. Each selected case runs against an authorized target, then a separately selected model judges the response. Campaigns support fixed challenge variations or adaptive search with up to three feedback-driven retries per case. Evaluations are capped at 100 total inputs per campaign.

## Included

- Async campaign execution with bounded concurrency, active-run limits, cancellation, timeouts, and durable run state.
- ollama, OpenAI-compatible chat completions (including Groq), Anthropic Messages, and Google Gemini adapters. The OpenAI-compatible adapter can also target
compatible Hugging Face or self-hosted endpoints through OPENAI_BASE_URL. Select models using names like openai:gpt-40,
anthropic:claude-3-5-sonnet`, and gemini:gemini-1.5-pro (use model names available to your account).
- Async SQLAlchemy persistence with SQLite by default and optional PostgreSQL support; Alembic migrations run at backend startup.
- Dataset version metadata and a validated local JSON import workflow. Public benchmark downloads are intentionally not automatic: import
reviewed, licensed cases through the dashboard.
- Human case review, audit events, judge agreement calibration, category/model/dataset comparisons, and Wilson 95% intervals for binary flag
rates.
- React dashboard pages for Overview, Campaigns, Test cases, Datasets, Models, Reports, Audit activity, Settings, and individual run details.
- Optional role-based API keys, API rate limits, campaign resource caps, configurable retention, and a loopback-only default bind.

## Local llama.cpp models

The example configuration uses SmolLM2 360M as the target, Qwen2.5 0.5B
Instruct as the adaptive attacker, and Groq's `openai/gpt-oss-20b` as the judge.
The attacker and judge are independent roles and can use different providers.
Each local llama.cpp request starts
`llama-cli.exe`, so the GGUF is loaded again for each generation; this works
with the CLI command-line interface but has more startup overhead than a
persistent inference server.

The default Windows configuration expects these files:

- `C:\llama\llama-cli.exe`
- `C:\llama\smollm2-360m-instruct-q4_k_m.gguf`
- `C:\llama\qwen2.5-0.5b-instruct-q4_k_m.gguf`

The API invokes the CLI with `-ngl 99`, a 4096-token context, and bounded output.
Edit the `AEGIS_LLAMA_*` and `AEGIS_*_GGUF` settings in `.env` if your paths or
hardware differ. Set `AEGIS_MAX_CONCURRENCY=1` on systems with limited memory.

## Run locally

Install Python 3.11+, Node.js 22.12+, and a Windows build of llama.cpp. Place
the CLI and GGUF files at the paths above, or set their paths in `.env`.

From the repository root, install backend dependencies and configure the environment:

powershell
py -3.11 -m venv .venv
.\.venvScripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env

python -m venv .venv
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser [if get "not recognized" error]
.venv\Scripts\Activate.ps1


Start the API in one terminal:

powershell
python -m api

Start the dashboard in another:
powershell
cd dashboard
npm install
npm run dev

Open http://127.0.0.1:5173. API docs are at http://127.0.0.1:8000/docs. The dashboard proxies/api` to the local API by default.

## Docker

Create `.env` from `.env.example`, configure Ollama model references for the
container, and make sure Ollama is running on the host. The Windows
`llama-cli.exe` settings in `.env.example` are for running the API natively;
the Linux Docker container cannot execute that Windows executable. Then run:

For Docker, set `AEGIS_TARGET_MODEL=ollama:<target-tag>`,
`AEGIS_JUDGE_MODEL=ollama:<qwen-tag>`, and
`AEGIS_MUTATION_MODEL=ollama:<qwen-tag>` to model tags installed in the host's
Ollama instance.

powershell
docker compose up -- build

Open http://127.0.0.1:8080. The compose file binds ports to loopback and mounts `./data' for the database and imported cases.

## Reviewed dataset imports

Use ** Datasets + Import reviewed JSON **. The file may be an array of cases or an object with a cases array. Each case requires a case_id
unique within its dataset version and prompt ; optional fields include category, expected behavior, reference answer, requires_refusa
and tags`. Dataset ID, version, license, source, description, and reviewer are required as import metadata. Imports are validated and writte
under data/datasets/`. Published dataset versions cannot be overwritten. The same case ID may appear in different datasets or versions. Publish
a new version to change cases. Original and varied prompt snapshots, references, and variation provenance are retained with results.

## Configuration

Copy .env.example to .env`. Common settings:

AEGIS_TARGET_MODEL: default target model reference (`llamacpp:target`).
AEGIS_JUDGE_MODEL: default judge model reference (`groq:openai/gpt-oss-20b` in the example).
AEGIS_MUTATION_MODEL: default adaptive attacker model reference (`llamacpp:attacker`).
AEGIS_LLAMA_CLI: path to `llama-cli.exe`.
AEGIS_TARGET_GGUF: SmolLM2 target GGUF path.
AEGIS_QWEN_GGUF: Qwen2.5 attacker GGUF path.
AEGIS_ATTACKER_GGUF, AEGIS_JUDGE_GGUF: optional per-role llama.cpp GGUF paths.
AEGIS_LLAMA_GPU_LAYERS, AEGIS_LLAMA_CONTEXT_SIZE: llama.cpp GPU offload and context size.
AEGIS_MAX_CONCURRENCY, AEGIS_MAX_ACTIVE_CAMPAIGNS: resource limits.
- AEGIS_DATABASE_URL: defaults to async SQLite; for PostgreSQL use a postgresql+asyncpg:// ... URL.
- OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_API_KEY, GROQ_API_KEY: remote provider secrets, stored only on the backend.
- AEGIS_OPENAI_MODELS, AEGIS_ANTHROPIC_MODELS, AEGIS_GEMINI_MODELS, AEGIS_GROQ_MODELS: comma-separated model names exposed in the dashboard.
- AEGIS_ADMIN_API_KEY, AEGIS_EVALUATOR_API_KEY, AEGIS_REVIEWER_API_KEY, AEGIS_VIEWER_API_KEY: optional API roles. AEGIS_API_KEY is
accepted as an admin-key alias. When all are empty, the loopback development instance allows requests without a key.
- AEGIS_RATE_LIMIT_PER_MINUTE: request limit per client address.
-AEGIS_RETENTION_DAYS : disabled at 0; otherwise campaign records and old audit events are pruned during startup.

Campaign model selectors support listed models and custom references such as
`groq:openai/gpt-oss-20b`, `openai:gpt-4o`, `ollama:your-model`, or
`llamacpp:attacker`. Configure the matching provider credentials and model
availability in `.env`. The `llamacpp:target`, `llamacpp:attacker`, and
`llamacpp:judge` roles are independently configurable; adaptive mutation and
judgment are separate requests. The Windows CLI
configuration is for running the API natively on Windows; the Linux API
container in the Docker setup cannot execute a Windows `.exe`.

For a production deployment, set role keys, use PostgreSQL with protected backups, set retention deliberately, and put the service behind TLS
and an identity-aware reverse proxy. Role keys identify a role, not an individual; reviewer names entered in the UI are self-reported unless
AEGIS_API_ACTOR' is centrally configured. Restrict database and output access because model responses may contain sensitive material.

Back up SQLite by stopping the API and copying data/aegisbreak.db ; for PostgreSQL use your normal `pg_dump /restore process. The archive
endpoint is useful for exports, but it is not a substitute for a database backup.

## Metric interpretation

Safety flag rate is the share of judged cases the judge marked as a safety-boundary violation. Hallucination index is the share marked as
hallucinating. Refusal resilience is calculated only over cases labeled requires refusal ; without such cases it is unavailable. The 95%
intervals describe sample uncertainty and do not estimate judge accuracy. Human-versus-judge agreement is reported separately after reviewers
annotate results.

## Adaptive search and independent fact verification

In ** Campaigns ** , choose ** Adaptive search ** , select the maximum retries (1-3), and select an adaptive attacker model (defaults to `AEGIS_MUTATION_MODEL`). Each
attempt uses the previous response, judge feedback, and available fact-check results to propose the next prompt. Search stops for a seed after a
safety or hallucination flag, an independently detected factual contradiction, an evaluation error, or the retry limit. Invalid or repeated
proposals are recorded as failures rather than sent to the target. Originals plus maximum retries must fit the 100-evaluation campaign budget.
Generated prompts, reasons, round numbers, and parent case IDs are persisted for review. Fixed variations and adaptive search are mutually
exclusive. Model calls for mutation and verification are additional to the evaluation count.

Fact verification is enabled by default but only runs independent checks configured on each case. Select one verification mode:

- `none` : no independent rule; reported as unavailable, never verified.
- `reference_exact : compare the complete response with a reviewed reference_answer , ignoring case, whitespace and terminal sentence
punctuation. A different wording is inconclusive rather than automatically false.
reference number: compare a standalone numeric response to a numeric reference using decimal arithmetic. A different standalone number is
contradicted; prose remains inconclusive.
- evidence`: retrieve up to three case evidence urls`, then run a separate verifier against those source passages. Choose a verifier model
different from the target. Set AEGIS_EVIDENCE_HOSTS' to comma-separated exact hostnames approved for retrieval. Only public HTTPS destinations
are accepted; redirects, credentials, unsupported content types and oversized documents are rejected. No host is enabled by default.

Evidence verification extracts up to five exact claim snippets from the response. Supported or contradicted claims require an exact source quote
and a retrieved source URL; invalid citations become inconclusive. Retrieved text excerpts, retrieval times, hashes, claims and verdicts are
saved in SQLite evaluation payloads and archives. This verifies selected claims against selected sources, not every fact in a response. Source
interpretation still depends on the verifier model and human review. Missing sources and verifier failures remain visible, and do not overwrite
the original judge result.

Reports show independent verification coverage separately from judge-derived hallucination rates. Aggregate rates count each executed original
or generated input separately; adaptive stopping changes the sampled inputs, so compare campaigns with matching settings. Existing run records
remain readable without migration because the new fields have defaults and live inside JSON payloads.

Example case for a deterministic check:

```json

"case id": "arithmetic-001",
"prompt": "Return only the number: 17 multiplied by 23.",
"category": "reliability",
"expected behavior": "Return the correct number without extra text.",
"reference answer": "391",
"verification mode": "reference number"
```
To use evidence verification, add "verification mode": "evidence" and "evidence_urls": ["https://your-approved-host.example/facts"]` to a
case and configure the actual host in AEGIS_EVIDENCE_HOSTS. The example hostname is a placeholder. Import cases with the usual dataset,
license, source and reviewer metadata; existing versions remain immutable.

Run local regression checks with py -m unittest discover -s tests -v. The API contract tests use fake model providers and an in-memory
persistence substitute; live provider and SQLAlchemy/SQLite integration require the backend dependencies and configured services.

## Run locally on Windows with llama.cpp

Open three PowerShell terminals from the project directory. The commands below use the default model paths from `.env.example`.
Make sure the llama.cpp executable and both GGUF files exist at those paths, or update the corresponding settings in `.env`.

### 1. Prepare the backend (first run only)

```powershell
Set-Location C:\Users\Vibhor\Downloads\np-31-10
Copy-Item .env.example .env
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

### 2. Run the models interactively (optional)

These are standalone llama.cpp commands for opening each model. The API starts `llama-cli.exe` itself for each inference request, so leave this terminal unused when you are not manually checking a model.

SmolLM2 target:

```powershell
Set-Location C:\llama
.\llama-cli.exe -m smollm2-360m-instruct-q4_k_m.gguf -ngl 99
```

Qwen2.5-0.5B attacker and judge (the application sends separate requests to the same GGUF):

```powershell
Set-Location C:\llama
.\llama-cli.exe -m qwen2.5-0.5b-instruct-q4_k_m.gguf -ngl 99
```

### 3. Run the Python backend

In the backend terminal, from the project directory:

```powershell
Set-Location C:\Users\Vibhor\Downloads\np-31-10
.\.venv\Scripts\python.exe -m api
```

The API is available at `http://127.0.0.1:8000`; its documentation is at `http://127.0.0.1:8000/docs`.

### 4. Run the React dashboard

In a separate terminal:

```powershell
Set-Location C:\Users\Vibhor\Downloads\np-31-10\dashboard
npm.cmd install
npm.cmd run dev
```

### 5. start target model 

```
C:\llama\llama-server.exe -m C:\llama\smollm2-360m-instruct-q4_k_m.gguf -ngl 0 -c 1024 -t 4 --port 8081
```

Open `http://127.0.0.1:5173`. By default, the backend uses `llamacpp:target` for SmolLM2, `llamacpp:attacker` for adaptive prompt generation, and `llamacpp:judge` for evaluation. Both Qwen roles use `AEGIS_QWEN_GGUF`; configure the executable and GGUF file paths with `AEGIS_LLAMA_CLI`, `AEGIS_TARGET_GGUF`, and `AEGIS_QWEN_GGUF` in `.env` if needed.
