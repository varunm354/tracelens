# tracelens Python SDK

> For a product overview, architecture diagram, and quick start, see the [root README](../README.md).

Python SDK for [TraceLens](https://github.com/varunmohanraj/tracelens) — observability and evaluation for RAG and AI agent systems.

## Installation

```bash
pip install -e .   # from sdk/ directory (local dev)
```

## Quickstart

```python
from tracelens import TraceLensClient
from tracelens.trace import trace

client = TraceLensClient(base_url="http://localhost:8000")

with trace("rag.answer_question", client=client, metadata={"user_id": "u_1"}) as t:
    span = client.create_span(
        trace_id=t.trace_id,
        name="retrieve_chunks",
        kind="retrieval",
        metadata={"top_k": 5},
    )
    eval_ = client.create_evaluation(
        trace_id=t.trace_id,
        relevance_score=0.92,
        faithfulness_score=0.88,
        groundedness_score=0.95,
        notes="Grounded and on-topic.",
    )
```

## RAG observations

Record a question, answer, and retrieved contexts on a trace. Contexts can be plain
strings or dicts (strings are normalized to `{"text": ...}` by the backend). Set
`auto_evaluate=True` to have the backend judge the observation synchronously.

```python
from tracelens import TraceLensClient, TraceLensError

client = TraceLensClient(base_url="http://localhost:8000")
trace = client.create_trace(name="rag.answer_question")

try:
    obs = client.create_rag_observation(
        trace_id=trace.trace_id,
        question="What is the capital of France?",
        answer="The capital of France is Paris.",
        contexts=[
            {"text": "Paris is the capital city of France.", "score": 0.97},
            {"text": "France is a country in Western Europe."},
        ],
        model="gpt-4o",
        latency_ms=342,
        usage={"prompt_tokens": 120, "completion_tokens": 40, "total_tokens": 160},
        reference_answer="Paris",
        metadata={"user_id": "u_1"},
        auto_evaluate=True,
        judge="heuristic",  # or "llm"; omit to use the server default
    )
except TraceLensError as exc:
    print(f"Request failed ({exc.status_code}): {exc.detail}")
else:
    print(obs.evaluation_status)
    for ev in obs.evaluations:
        print(ev.metric, ev.score, ev.reason)
```

The returned `RAGObservationData` includes `evaluation_status` and `evaluations`
(a list of `RAGEvaluationResultData`; empty unless `auto_evaluate=True`).

A plain `list[str]` is also accepted for `contexts`.

## Requirements

- Python 3.10+
- A running TraceLens backend (`docker compose up` from repo root)
