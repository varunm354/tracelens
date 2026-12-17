#!/usr/bin/env python3
"""
Seed TraceLens with three simulated RAG demo traces (heuristic judge only).

Idempotent: traces are keyed by demo_seed_id + demo_example_id in metadata.
Re-running skips examples that already exist (via GET /v1/traces). Never deletes data.

Requires a writable API (TRACELENS_DEMO_READ_ONLY=false).

Run:
    cd sdk && pip install -e .
    python ../examples/demo_seed/seed_traces.py

    TRACELENS_BASE_URL=http://localhost:8100 python ../examples/demo_seed/seed_traces.py
"""

from __future__ import annotations

import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from tracelens import TraceLensClient
from tracelens.client import TraceLensError
from tracelens.types import RAGObservationData

# Bump only when demo content changes materially; new id allows re-seeding alongside old.
DEMO_SEED_ID = "tracelens-public-demo-v1"

DEMO_META = {"demo": True, "simulated": True, "demo_seed_id": DEMO_SEED_ID}

UTC = timezone.utc


def _dashboard_url(trace_id: uuid.UUID) -> str:
    base = os.environ.get("TRACELENS_DASHBOARD_URL", "http://localhost:3000").rstrip("/")
    return f"{base}/traces/{trace_id}"


def _list_all_traces(client: TraceLensClient) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    offset = 0
    limit = 100
    while True:
        resp = client._session.get(
            f"{client.base_url}/v1/traces",
            params={"limit": limit, "offset": offset},
            timeout=client.timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        batch = data.get("items") or []
        items.extend(batch)
        total = data.get("total", len(items))
        offset += len(batch)
        if offset >= total or not batch:
            break
    return items


def _find_seeded_trace(client: TraceLensClient, example_id: str) -> dict[str, Any] | None:
    for item in _list_all_traces(client):
        meta = item.get("metadata") or {}
        if meta.get("demo_seed_id") == DEMO_SEED_ID and meta.get("demo_example_id") == example_id:
            return item
    return None


def _print_scores(trace_id: uuid.UUID, observation: RAGObservationData) -> None:
    print(f"  trace_id: {trace_id}")
    print(f"  dashboard: {_dashboard_url(trace_id)}")
    print(f"  evaluation_status: {observation.evaluation_status}")
    for ev in observation.evaluations:
        print(
            f"  {ev.metric}: score={ev.score}  evaluator={ev.evaluator}  "
            f"judge_version={ev.judge_version}"
        )
        if ev.reason:
            print(f"    reason: {ev.reason}")


def _observation_from_api(client: TraceLensClient, trace_id: str) -> RAGObservationData:
    resp = client._session.get(
        f"{client.base_url}/v1/traces/{trace_id}/rag",
        timeout=client.timeout,
    )
    resp.raise_for_status()
    items = resp.json().get("items") or []
    if not items:
        raise RuntimeError(f"No RAG observations on trace {trace_id}")
    raw = items[0]
    evaluations = [client._rag_eval_from_dict(e) for e in raw.get("evaluations") or []]
    return RAGObservationData(
        rag_observation_id=uuid.UUID(raw["rag_observation_id"]),
        trace_id=uuid.UUID(raw["trace_id"]),
        question=raw["question"],
        answer=raw["answer"],
        model=raw.get("model"),
        contexts=raw.get("contexts") or [],
        latency_ms=raw.get("latency_ms"),
        usage=raw.get("usage"),
        reference_answer=raw.get("reference_answer"),
        metadata=raw.get("metadata"),
        evaluation_status=raw["evaluation_status"],
        created_at=datetime.fromisoformat(raw["created_at"].replace("Z", "+00:00")),
        evaluations=evaluations,
    )


def _span_meta(extra: dict[str, Any] | None = None) -> dict[str, Any]:
    base = {"demo": True, "simulated": True, "demo_seed_id": DEMO_SEED_ID}
    if extra:
        base.update(extra)
    return base


def _seed_example(
    client: TraceLensClient,
    *,
    name: str,
    example_id: str,
    question: str,
    contexts: list[str],
    answer: str,
) -> None:
    print(f"\n=== {name} ({example_id}) ===")
    existing = _find_seeded_trace(client, example_id)
    if existing:
        tid = uuid.UUID(existing["trace_id"])
        print("  status: skipped (already seeded)")
        obs = _observation_from_api(client, str(tid))
        _print_scores(tid, obs)
        return

    trace_meta = {
        **DEMO_META,
        "demo_example_id": example_id,
    }
    trace = client.create_trace(name=name, metadata=trace_meta)
    t0 = datetime(2026, 1, 15, 12, 0, 0, tzinfo=UTC)

    # SIMULATED retrieval span (fixed 45 ms window).
    ret_start = t0
    ret_end = t0 + timedelta(milliseconds=45)
    client.create_span(
        trace_id=trace.trace_id,
        name="simulate.retrieve",
        kind="retrieval",
        start_time=ret_start,
        end_time=ret_end,
        metadata=_span_meta({"top_k": len(contexts) or 0, "duration_ms": 45}),
    )

    # SIMULATED generation span (fixed 120 ms window).
    gen_start = ret_end + timedelta(milliseconds=5)
    gen_end = gen_start + timedelta(milliseconds=120)
    client.create_span(
        trace_id=trace.trace_id,
        name="simulate.generate",
        kind="llm",
        start_time=gen_start,
        end_time=gen_end,
        metadata=_span_meta({"model": "demo-simulator", "duration_ms": 120}),
    )

    observation = client.create_rag_observation(
        trace_id=trace.trace_id,
        question=question,
        answer=answer,
        contexts=contexts,
        model="demo-simulator",
        latency_ms=120,
        metadata=_span_meta({"demo_example_id": example_id}),
        auto_evaluate=True,
        judge="heuristic",
    )
    print("  status: created")
    _print_scores(trace.trace_id, observation)


EXAMPLES = [
    {
        "name": "demo.rag.grounded",
        "example_id": "grounded",
        "question": "What is the refund window?",
        "contexts": ["Customers can request a refund within 30 days of purchase."],
        "answer": "You may request a refund within 30 days of purchase.",
    },
    {
        "name": "demo.rag.unsupported",
        "example_id": "unsupported",
        "question": "What is the refund window?",
        "contexts": [
            "Paris is the capital of France.",
            "The Eiffel Tower was completed in 1889.",
        ],
        "answer": "You may request a refund within 30 days of purchase.",
    },
    {
        "name": "demo.rag.empty_context",
        "example_id": "empty_context",
        "question": "What is the refund window?",
        "contexts": [],
        "answer": "Refunds are available within 30 days of purchase.",
    },
]


def main() -> None:
    base_url = os.environ.get("TRACELENS_BASE_URL", "http://localhost:8000")
    client = TraceLensClient(base_url=base_url)

    try:
        health = client._session.get(f"{client.base_url}/healthz", timeout=client.timeout)
        health.raise_for_status()
    except Exception as exc:
        print(f"Cannot reach API at {base_url}: {exc}", file=sys.stderr)
        sys.exit(1)

    for ex in EXAMPLES:
        try:
            _seed_example(client, **ex)
        except TraceLensError as exc:
            if exc.status_code == 403 and "read-only" in exc.detail.lower():
                print(
                    "  error: API is in demo read-only mode. Seed a private writable instance "
                    "with TRACELENS_DEMO_READ_ONLY=false, then enable read-only for visitors.",
                    file=sys.stderr,
                )
                sys.exit(1)
            raise


if __name__ == "__main__":
    main()