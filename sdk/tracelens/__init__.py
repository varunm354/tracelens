"""
tracelens — Python SDK for TraceLens.

Quickstart::

    from tracelens import TraceLensClient
    from tracelens.trace import trace

    client = TraceLensClient(base_url="http://localhost:8000")

    with trace("rag.answer_question", client=client) as t:
        span = client.create_span(t.trace_id, name="retrieve", kind="retrieval")
        eval_ = client.create_evaluation(
            t.trace_id,
            relevance_score=0.9,
            faithfulness_score=0.85,
            groundedness_score=0.88,
        )
"""

from tracelens.client import TraceLensClient, TraceLensError
from tracelens.types import (
    EvaluationData,
    RAGEvaluationResultData,
    RAGObservationData,
    SpanData,
    TraceData,
)

__all__ = [
    "RAGObservationData",
    "RAGEvaluationResultData",
    "TraceLensClient",
    "TraceLensError",
    "TraceData",
    "SpanData",
    "EvaluationData",
]
