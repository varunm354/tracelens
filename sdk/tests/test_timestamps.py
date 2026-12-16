import uuid
from datetime import datetime, timedelta, timezone

import pytest
import responses

from tracelens import TraceLensClient
from tracelens.client import _parse_datetime

BASE = "http://test"
TID = str(uuid.uuid4())
Z_TS = "2026-12-16T01:15:24.573712Z"
Z_DT = datetime(2026, 12, 16, 1, 15, 24, 573712, tzinfo=timezone.utc)


@pytest.fixture
def client():
    return TraceLensClient(base_url=BASE)


def test_parse_z_suffix():
    assert _parse_datetime(Z_TS) == Z_DT
    assert _parse_datetime("2026-12-16T01:15:24Z") == Z_DT.replace(microsecond=0)


def test_parse_offsets_still_work():
    dt = _parse_datetime("2026-12-16T01:15:24.573712+00:00")
    assert dt == Z_DT
    dt = _parse_datetime("2026-12-15T17:15:24.573712-08:00")
    assert dt == Z_DT
    assert dt.utcoffset() == timedelta(hours=-8)


@responses.activate
def test_create_trace_z(client):
    responses.post(
        f"{BASE}/v1/traces",
        json={"trace_id": TID, "name": "t", "metadata": None, "created_at": Z_TS},
        status=201,
    )
    assert client.create_trace("t").created_at == Z_DT


@responses.activate
def test_create_span_z(client):
    responses.post(
        f"{BASE}/v1/traces/{TID}/spans",
        json={
            "span_id": str(uuid.uuid4()),
            "trace_id": TID,
            "name": "s",
            "kind": "llm",
            "start_time": Z_TS,
            "end_time": Z_TS,
            "metadata": None,
            "created_at": Z_TS,
        },
        status=201,
    )
    span = client.create_span(TID, "s", "llm")
    assert span.start_time == Z_DT
    assert span.end_time == Z_DT
    assert span.created_at == Z_DT


@responses.activate
def test_create_evaluation_z(client):
    responses.post(
        f"{BASE}/v1/traces/{TID}/evaluations",
        json={
            "evaluation_id": str(uuid.uuid4()),
            "trace_id": TID,
            "relevance_score": 0.9,
            "faithfulness_score": 0.9,
            "groundedness_score": 0.9,
            "notes": None,
            "created_at": Z_TS,
        },
        status=201,
    )
    assert client.create_evaluation(TID, 0.9, 0.9, 0.9).created_at == Z_DT


@responses.activate
def test_create_rag_observation_z(client):
    obs_id = str(uuid.uuid4())
    responses.post(
        f"{BASE}/v1/traces/{TID}/rag",
        json={
            "rag_observation_id": obs_id,
            "trace_id": TID,
            "question": "q",
            "answer": "a",
            "model": None,
            "contexts": [],
            "latency_ms": None,
            "usage": None,
            "reference_answer": None,
            "metadata": None,
            "evaluation_status": "complete",
            "created_at": Z_TS,
            "evaluations": [
                {
                    "evaluation_result_id": str(uuid.uuid4()),
                    "trace_id": TID,
                    "rag_observation_id": obs_id,
                    "span_id": None,
                    "metric": "overall",
                    "score": 0.5,
                    "reason": None,
                    "source": "auto",
                    "evaluator": None,
                    "judge_version": None,
                    "status": "complete",
                    "error": None,
                    "metadata": None,
                    "created_at": Z_TS,
                }
            ],
        },
        status=201,
    )
    obs = client.create_rag_observation(TID, "q", "a", [])
    assert obs.created_at == Z_DT
    assert obs.evaluations[0].created_at == Z_DT
