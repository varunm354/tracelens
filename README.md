# TraceLens

**Observability and automatic evaluation for RAG and AI agent pipelines.**

TraceLens gives you a clear view into every AI request — what was retrieved, how long each step took, whether the answer was faithful to the source material, and why. Instrument your Python code with the SDK, and the dashboard does the rest.

> RAG = Retrieval-Augmented Generation — a common pattern where an AI system fetches relevant documents before generating an answer. TraceLens is purpose-built to debug and evaluate these pipelines.

---

## Dashboard

### Trace detail — span waterfall + automatic RAG evaluation

![Trace detail with span waterfall and RAG evaluation scores](docs/trace-detail.png)

### Trace list — health, latency, spans, and score at a glance

![Trace list with health badges and evaluation scores](docs/trace-list.png)

---

## What it does

- **Traces every AI request** — each call to your RAG pipeline becomes a trace with a full span waterfall showing retrieval time, LLM time, and tool calls.
- **Automatic RAG evaluation** — send a question, answer, and retrieved contexts; TraceLens scores context relevance, faithfulness, and answer quality with no manual labeling.
- **Two evaluation modes** — a free deterministic heuristic judge (no API key, always available) and an optional OpenAI-backed LLM judge with automatic fallback.
- **Dark, developer-focused dashboard** — trace list with health badges, per-trace span waterfall, latency breakdown, and a dedicated RAG Evaluations section with expandable metric reasons and context previews.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  Your Python application                                         │
│                                                                  │
│  from tracelens import TraceLensClient                          │
│  from tracelens.trace import trace                              │
│                                                                  │
│  with trace("rag.pipeline", client=client) as t:               │
│      client.create_span(trace_id=t.trace_id, kind="retrieval") │
│      client.create_span(trace_id=t.trace_id, kind="llm")       │
│      client.create_rag_observation(..., auto_evaluate=True)    │
└──────────────────────────────────────────────┬──────────────────┘
                                               │ HTTP / REST
                           ┌───────────────────▼──────────────────┐
                           │  FastAPI backend  (Python 3.11)       │
                           │                                       │
                           │  POST /v1/traces/{id}/rag             │
                           │  ┌───────────────────────────────┐   │
                           │  │  Evaluation service            │   │
                           │  │  ├─ HeuristicJudge  (default) │   │
                           │  │  ├─ LLMJudge        (OpenAI)  │   │
                           │  │  └─ FallbackRAGJudge (safety) │   │
                           │  └───────────────────────────────┘   │
                           │                                       │
                           │  PostgreSQL                           │
                           │  ├─ traces / spans                   │
                           │  ├─ rag_observations                 │
                           │  └─ evaluation_results               │
                           └───────────────────┬──────────────────┘
                                               │
                           ┌───────────────────▼──────────────────┐
                           │  Next.js 14 dashboard  (TypeScript)   │
                           │                                       │
                           │  /traces         → trace list         │
                           │  /traces/:id     → trace detail       │
                           │    ├─ span waterfall                  │
                           │    ├─ latency breakdown               │
                           │    ├─ trace evaluations               │
                           │    └─ RAG Evaluations                 │
                           │         context_relevance             │
                           │         faithfulness                  │
                           │         answer_quality                │
                           │         overall                       │
                           └───────────────────────────────────────┘
```

---

## Quick start

Requires [Docker](https://www.docker.com/get-started) and [Docker Compose](https://docs.docker.com/compose/).

```bash
git clone https://github.com/varunmohanraj/tracelens.git
cd tracelens
cp .env.example .env
docker compose up --build
```

| Service | URL |
|---|---|
| Dashboard | http://localhost:3000 |
| API | http://localhost:8000 |
| Swagger UI | http://localhost:8000/docs |

### Ports already in use?

The ports in `.env` are **host ports** — where Docker publishes each service on your machine. Inside the Compose network the containers always use their fixed ports (Postgres `5432`, API `8000`, dashboard `3000`), and the Docker backend always connects to `db:5432`. So you can move the host side freely without breaking container-to-container traffic.

| Service | `.env` variable | Default | Example alternate |
|---|---|---|---|
| Dashboard | `FRONTEND_PORT` | 3000 | 3100 |
| API | `BACKEND_PORT` | 8000 | 8100 |
| Postgres | `POSTGRES_HOST_PORT` | 5432 | 5532 |

`POSTGRES_HOST` / `POSTGRES_PORT` in `.env` only apply when you run the backend *outside* Docker; the Docker backend ignores them.

Because the dashboard runs in your browser, two more values must follow the new host ports. Edit them in `.env`:

```bash
FRONTEND_PORT=3100
BACKEND_PORT=8100
POSTGRES_HOST_PORT=5532
NEXT_PUBLIC_API_URL=http://localhost:8100                       # browser → API (host port)
CORS_ORIGINS=http://localhost:3100,http://127.0.0.1:3100        # allow the dashboard's origin
```

Then `docker compose up --build` as usual. To run a second, isolated copy alongside an existing stack, add a project name and the stack gets its own database volume: `docker compose -p tracelens-alt up --build`.

Point the SDK quickstart at the alternate API with `TRACELENS_BASE_URL` (default `http://localhost:8000`):

```bash
cd sdk && pip install -e .
TRACELENS_BASE_URL=http://localhost:8100 python ../examples/rag_quickstart/trace_example.py
```

---

## SDK usage

Install the SDK (local dev):

```bash
cd sdk && pip install -e .
```

### Recommended flow: trace, spans, RAG observation, evaluation

The complete flow, using only the SDK (the same script lives in `examples/rag_quickstart/trace_example.py`):

```python
from datetime import datetime, timezone

from tracelens import TraceLensClient
from tracelens.trace import trace

# 1. Create a client
client = TraceLensClient(base_url="http://localhost:8000")

question = "What is retrieval-augmented generation?"

# 2. Open a trace (the context manager creates it on entry)
with trace("rag.answer_question", client=client, metadata={"user_id": "u_1"}) as t:

    # 3a. Retrieval span
    t0 = datetime.now(timezone.utc)
    # SIMULATED retrieval: hard-coded chunks, no vector store is queried.
    chunks = [
        "RAG stands for Retrieval-Augmented Generation.",
        "It fetches relevant documents before generating a response.",
    ]  # ← replace with your real vector search
    client.create_span(
        trace_id=t.trace_id,
        name="retrieve_chunks",
        kind="retrieval",
        start_time=t0,
        end_time=datetime.now(timezone.utc),
        metadata={"top_k": 2},
    )

    # 3b. LLM span
    t1 = datetime.now(timezone.utc)
    # SIMULATED generation: a hard-coded answer string, no model is called.
    answer = "RAG combines a retriever with a language model to ground answers in source documents."
    # ← replace with your real LLM call
    t2 = datetime.now(timezone.utc)
    client.create_span(
        trace_id=t.trace_id,
        name="openai.chat",
        kind="llm",
        start_time=t1,
        end_time=t2,
        metadata={"model": "gpt-4o-mini"},
    )

    # 4. Record the RAG observation and evaluate it synchronously
    observation = client.create_rag_observation(
        trace_id=t.trace_id,
        question=question,
        answer=answer,
        contexts=chunks,              # plain strings or {"text": ..., "score": ...} dicts
        model="gpt-4o-mini",
        latency_ms=int((t2 - t1).total_seconds() * 1000),
        auto_evaluate=True,           # run the judge now and return the results
    )

    # 5. Inspect the returned evaluation results
    print(observation.evaluation_status)          # "complete"
    for ev in observation.evaluations:
        print(ev.metric, ev.score, ev.reason)
```

`create_rag_observation()` returns a `RAGObservationData`. With `auto_evaluate=True`, its `evaluations` list holds one `RAGEvaluationResultData` per metric (`metric`, `score`, `reason`, `evaluator`, `judge_version`, `status`, `metadata`, …). Without `auto_evaluate`, the observation is stored with `evaluation_status == "skipped"` and no scores. Pass `judge="heuristic"` or `judge="llm"` to override the server's default judge for one call.

The default heuristic judge produces this for the example above:

```
complete
context_relevance 1.0  The retrieved context shares many key terms with the question.
faithfulness      0.22 The answer has little support from the retrieved context.
answer_quality    0.37 The answer addresses the question but could be more complete.
overall           0.54 Weighted average of context_relevance (1.00), faithfulness (0.22), and answer_quality (0.37).
```

The answer is a reasonable paraphrase, yet faithfulness is low because most of its words don't literally appear in the two short chunks. That is the lexical nature of the heuristic judge (see [Limitations](#limitations)).

---

## Evaluation system

TraceLens ships two evaluation judges, selectable per-request or via environment variable.

| Judge | How it works | Cost | Requires |
|---|---|---|---|
| `heuristic` *(default)* | Lexical word-overlap scoring — deterministic, offline, free. Text is lowercased and punctuation/hyphenation-normalised (`multi-hop` = `multihop`), and `RAG` is treated as equivalent to `retrieval-augmented generation`. | None | Nothing |
| `llm` *(optional)* | OpenAI chat completion with structured JSON output; judges meaning rather than word overlap, so it can give deeper semantic evaluation. | OpenAI API usage | `OPENAI_API_KEY` and the `openai` package |

**The heuristic judge is the default.** It needs no API key, makes no network calls, and returns identical scores for identical inputs.

**The LLM judge falls back to the heuristic judge on failure.** It is wrapped in a `FallbackRAGJudge`: if the OpenAI call fails for any reason (missing API key, `openai` not installed, timeout, API error, invalid JSON), the heuristic judge runs instead and every result's `metadata` carries `fallback_used: true` plus a `fallback_reason`. Successful LLM runs carry `fallback_used: false`.

> **Docker:** the backend image installs the `llm` extra (`pip install -e ".[llm]"`), so the OpenAI library is already included. The LLM judge is still opt-in and still needs a key: set `OPENAI_API_KEY` in `.env`, then recreate the backend (`docker compose up -d --build --no-deps backend`). Without a key, an `llm` request falls back to the heuristic judge (`fallback_reason: missing_api_key`). `heuristic` remains the default unless you set `TRACELENS_EVAL_JUDGE=llm` or pass `judge="llm"` per request.
>
> Running the backend outside Docker? Install the extra yourself: `cd backend && pip install -e ".[llm]"`.

### Metrics

Every evaluated RAG observation yields four results, in this order:

| Metric | What it measures | Heuristic judge computation |
|---|---|---|
| `context_relevance` | Do the retrieved contexts relate to the question? | Fraction of the question's meaningful words that appear in the contexts. |
| `faithfulness` | Is the answer supported by the retrieved contexts? | Fraction of the answer's meaningful words that appear in the contexts. |
| `answer_quality` | Is the answer substantive and on-topic? | 40% answer length (saturating at 15 meaningful words) + 60% fraction of the answer's words found in the question or contexts. |
| `overall` | Single summary score | Weighted average: 0.35 × `context_relevance` + 0.35 × `faithfulness` + 0.30 × `answer_quality`. |

Scores are in the range 0.0–1.0 (rounded to 2 decimals) and each comes with a human-readable `reason`. Stop-words are ignored by the heuristic judge. If no contexts are provided, `context_relevance` and `faithfulness` are 0.0.

### Public demo (read-only)

For a hosted demo where visitors should browse but not ingest data, set:

```bash
TRACELENS_DEMO_READ_ONLY=true
```

With this flag, the backend returns **403** with `Public demo is read-only` on all `POST`, `PUT`, `PATCH`, and `DELETE` requests. `GET`, `HEAD`, and `OPTIONS` continue to work. Hiding buttons in the dashboard is not enough — enforcement is on the API.

On public deployments you should also **omit `OPENAI_API_KEY`** (leave it empty) so no paid LLM evaluations can run, even if someone crafts a request. The heuristic judge remains available for read paths that display stored results.

Local development leaves `TRACELENS_DEMO_READ_ONLY=false` (default) so SDK ingestion works normally.

**Seeding demo traces** — on a private writable instance *before* you turn on read-only mode:

```bash
# API must accept writes (TRACELENS_DEMO_READ_ONLY=false)
cd sdk && pip install -e .
python ../examples/demo_seed/seed_traces.py
```

The script creates three simulated RAG examples (grounded, unsupported answer, empty context) with `judge="heuristic"` only. It is idempotent: re-runs skip traces that already carry the stable `demo_seed_id` metadata. It never deletes traces and does not bypass read-only mode. Override the API with `TRACELENS_BASE_URL` and the dashboard link prefix with `TRACELENS_DASHBOARD_URL` (default `http://localhost:3000`).

### Limitations

- **Heuristic scoring is not semantic ground truth.** It measures word overlap, so a correct paraphrase can score low and a fluent answer that reuses context vocabulary can score high. Use it as a cheap, repeatable signal, not as proof of correctness.
- **LLM judging adds cost and latency.** Each LLM evaluation is a synchronous OpenAI call made while your `create_rag_observation(..., auto_evaluate=True)` request waits (bounded by `TRACELENS_LLM_JUDGE_TIMEOUT_SECONDS`), and it bills against your OpenAI account.
- **TraceLens observes applications; it does not orchestrate agents.** You run your own retrieval, LLM calls and tools; TraceLens records and scores what you send it.

**Environment variables** (see `.env.example`):

```bash
TRACELENS_EVAL_JUDGE=heuristic          # default judge: "heuristic" | "llm"
OPENAI_API_KEY=sk-...                   # required only when judge="llm" (else falls back)
TRACELENS_LLM_JUDGE_MODEL=gpt-4.1-mini # OpenAI model for the LLM judge
TRACELENS_LLM_JUDGE_TIMEOUT_SECONDS=20 # timeout before heuristic fallback
```

Override the judge for a single request with `judge="llm"` in `client.create_rag_observation(...)` (or `"judge": "llm"` in the POST body).

---

## API reference

All endpoints are prefixed with the API root (`http://localhost:8000`). Full interactive docs at `/docs`.

| Method | Path | Description |
|---|---|---|
| `GET` | `/healthz` | Liveness + DB connectivity check |
| `POST` | `/v1/traces` | Create a trace |
| `GET` | `/v1/traces` | List traces (paginated) |
| `GET` | `/v1/traces/{id}` | Get a single trace |
| `POST` | `/v1/traces/{id}/spans` | Add a span to a trace |
| `GET` | `/v1/traces/{id}/spans` | List spans for a trace |
| `POST` | `/v1/traces/{id}/rag` | Ingest a RAG observation (+ optional auto-evaluate) |
| `GET` | `/v1/traces/{id}/rag` | List RAG observations for a trace |
| `POST` | `/v1/traces/{id}/evaluations` | Attach a manual evaluation |
| `GET` | `/v1/traces/{id}/evaluations` | List evaluations for a trace |

---

## Tech stack

| Layer | Technology |
|---|---|
| **Backend** | Python 3.11, FastAPI, SQLAlchemy 2, Pydantic v2, PostgreSQL 16 |
| **Evaluation** | Heuristic word-overlap judge + OpenAI structured output judge |
| **Frontend** | Next.js 14 (App Router), TypeScript, TanStack Query, Tailwind CSS, Framer Motion |
| **SDK** | Python, `requests` |
| **Infrastructure** | Docker Compose (single `docker compose up` from repo root) |

---

## Project structure

```
tracelens/
├── docker-compose.yml          # one-command local stack (db + backend + frontend)
├── .env.example                # all configurable env vars documented
│
├── backend/                    # FastAPI application
│   ├── app/
│   │   ├── main.py             # app factory, CORS, lifespan
│   │   ├── config.py           # pydantic-settings, reads .env
│   │   ├── db.py               # SQLAlchemy engine + session
│   │   ├── models/             # SQLAlchemy ORM models
│   │   │   ├── trace.py
│   │   │   ├── span.py
│   │   │   ├── rag_observation.py
│   │   │   └── evaluation_result.py
│   │   ├── routes/             # FastAPI routers (one file per resource)
│   │   │   ├── traces.py
│   │   │   ├── spans.py
│   │   │   ├── rag.py
│   │   │   └── evaluations.py
│   │   ├── schemas/            # Pydantic request/response schemas
│   │   └── services/
│   │       └── evaluation/     # pluggable judge system
│   │           ├── types.py    # RAGJudge protocol + MetricResult dataclass
│   │           ├── heuristic_judge.py
│   │           ├── llm_judge.py
│   │           ├── prompts.py  # versioned prompt templates
│   │           ├── factory.py  # FallbackRAGJudge + build_judge()
│   │           └── runner.py   # DB write path, evaluation lifecycle
│   └── tests/                  # pytest
│
├── frontend/                   # Next.js dashboard
│   ├── app/
│   │   ├── (app)/traces/       # trace list + trace detail pages
│   │   └── (marketing)/        # landing page
│   ├── components/
│   │   ├── traces/             # TraceDetail, SpanWaterfall
│   │   └── dashboard/          # Panel, MetricCard, EvaluationPanel,
│   │                           # RAGEvaluationPanel, RAGObservationCard
│   └── lib/
│       ├── api.ts              # typed API client (fetch wrappers)
│       ├── types.ts            # TypeScript interfaces mirroring backend schemas
│       ├── metrics.ts          # score/health derivation (pure functions)
│       └── ragMetrics.ts       # RAG-specific metric helpers
│
├── sdk/                        # Python SDK
│   └── tracelens/
│       ├── client.py           # TraceLensClient (HTTP wrapper)
│       ├── trace.py            # trace() context manager
│       └── types.py            # TraceData, SpanData, EvaluationData,
│                               #   RAGObservationData, RAGEvaluationResultData
│
├── examples/
│   ├── rag_quickstart/
│   │   └── trace_example.py    # end-to-end SDK quickstart
│   └── demo_seed/
│       └── seed_traces.py      # idempotent public-demo trace seeding
│
└── docs/
    ├── trace-detail.png        # dashboard screenshot — trace detail + RAG evals
    └── trace-list.png          # dashboard screenshot — trace list with health
```

---

## Running tests

```bash
cd backend
pip install -e ".[dev]"
pytest
```

The tests require a running PostgreSQL instance (by default `postgresql+psycopg2://tracelens:tracelens@localhost:5432/tracelens`; override with `TEST_DATABASE_URL`).

Tests cover RAG observation ingest, heuristic judge scoring, LLM judge with mocked OpenAI client, FallbackRAGJudge behavior, factory judge resolution, prompt generation, and route-level integration paths.

---

## Roadmap

- **Async evaluation queue** — Celery/Redis background workers for high-throughput pipelines
- **Dataset comparison** — diff evaluation scores across prompt versions or model upgrades
- **Alerting** — webhook notifications when overall score drops below a configurable threshold
- **Async SDK and batching** — non-blocking client with background flush
