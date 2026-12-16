"""
TraceLens SDK — quickstart example.

Simulates a minimal RAG pipeline:
  1. Create a trace for the whole request.
  2. Create a "retrieval" span representing the vector search step.
  3. Create an "llm" span representing the generation step.
  4. Record a RAG observation (question, answer, contexts) with auto_evaluate=True,
     so the backend judge scores it and returns the evaluation metrics.

Run:
    # Start the backend first:
    #   docker compose up  (from repo root)

    cd sdk
    pip install -e .
    python ../examples/rag_quickstart/trace_example.py

    # API on a different host port (e.g. BACKEND_PORT=8100):
    TRACELENS_BASE_URL=http://localhost:8100 python ../examples/rag_quickstart/trace_example.py
"""

from __future__ import annotations

import os
from datetime import datetime, timezone

from tracelens import TraceLensClient
from tracelens.trace import trace


def simulate_retrieval() -> list[str]:
    """Fake vector search — returns a list of chunk texts."""
    return [
        "RAG stands for Retrieval-Augmented Generation.",
        "It retrieves relevant source documents and uses them to ground a language model's answer.",
    ]


def simulate_llm(question: str, chunks: list[str]) -> str:
    """Fake LLM call — returns an answer grounded in the retrieved chunks."""
    return (
        "RAG stands for Retrieval-Augmented Generation. "
        "It retrieves relevant source documents and uses them to ground "
        "a language model's answer."
    )


def main() -> None:
    base_url = os.environ.get("TRACELENS_BASE_URL", "http://localhost:8000")
    client = TraceLensClient(base_url=base_url)

    question = "What is RAG?"

    with trace("rag.answer_question", client=client, metadata={"user_id": "u_demo"}) as t:
        print(f"Created trace: {t.trace_id}")

        # --- Retrieval span ---
        t0 = datetime.now(timezone.utc)
        chunks = simulate_retrieval()
        t1 = datetime.now(timezone.utc)

        retrieval_span = client.create_span(
            trace_id=t.trace_id,
            name="retrieve_chunks",
            kind="retrieval",
            start_time=t0,
            end_time=t1,
            metadata={"top_k": 2, "num_results": len(chunks)},
        )
        print(f"Created retrieval span: {retrieval_span.span_id}")

        # --- LLM span ---
        t2 = datetime.now(timezone.utc)
        answer = simulate_llm(question, chunks)
        t3 = datetime.now(timezone.utc)

        llm_span = client.create_span(
            trace_id=t.trace_id,
            name="openai.chat",
            kind="llm",
            start_time=t2,
            end_time=t3,
            metadata={"model": "gpt-4o-mini", "prompt_tokens": 120, "completion_tokens": 45},
        )
        print(f"Created LLM span: {llm_span.span_id}")
        print(f"Answer: {answer}")

        # --- RAG observation (auto-evaluated by the backend judge) ---
        observation = client.create_rag_observation(
            trace_id=t.trace_id,
            question=question,
            answer=answer,
            contexts=chunks,
            model="gpt-4o-mini",
            latency_ms=int((t3 - t2).total_seconds() * 1000),
            auto_evaluate=True,
        )
        print(f"Created RAG observation: {observation.rag_observation_id}")
        print(f"Evaluation status: {observation.evaluation_status}")
        for ev in observation.evaluations:
            print(f"  {ev.metric}: score={ev.score}  status={ev.status}  reason={ev.reason}")


if __name__ == "__main__":
    main()
