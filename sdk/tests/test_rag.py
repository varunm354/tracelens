import json
import uuid

import pytest
import responses

from tracelens import RAGEvaluationResultData, RAGObservationData, TraceLensClient, TraceLensError

BASE = "http://test"
TRACE_ID = uuid.uuid4()
OBS_ID = uuid.uuid4()
URL = f"{BASE}/v1/traces/{TRACE_ID}/rag"


def _eval(metric="relevance", score=0.8):
    return {
        "evaluation_result_id": str(uuid.uuid4()),
        "trace_id": str(TRACE_ID),
        "rag_observation_id": str(OBS_ID),
        "span_id": None,
        "metric": metric,
        "score": score,
        "reason": "overlap",
        "source": "auto",
        "evaluator": "heuristic",
        "judge_version": "v1",
        "status": "completed",
        "error": None,
        "metadata": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    }


def _obs(evaluations=None, status="skipped", contexts=None):
    return {
        "rag_observation_id": str(OBS_ID),
        "trace_id": str(TRACE_ID),
        "question": "q",
        "answer": "a",
        "model": "gpt-4o",
        "contexts": contexts if contexts is not None else [{"text": "ctx"}],
        "latency_ms": 12,
        "usage": {"total_tokens": 3},
        "reference_answer": "ref",
        "metadata": {"k": "v"},
        "evaluation_status": status,
        "created_at": "2026-01-01T00:00:00+00:00",
        "evaluations": evaluations or [],
    }


@pytest.fixture
def client():
    return TraceLensClient(base_url=BASE)


@responses.activate
def test_minimal_payload_and_path(client):
    responses.post(URL, json=_obs(), status=201)
    client.create_rag_observation(trace_id=TRACE_ID, question="q", answer="a", contexts=["ctx"])
    req = responses.calls[0].request
    assert req.url == URL
    assert json.loads(req.body) == {
        "question": "q",
        "answer": "a",
        "contexts": ["ctx"],
        "auto_evaluate": False,
    }


@responses.activate
def test_full_payload_with_dict_contexts(client):
    responses.post(URL, json=_obs(), status=201)
    ctxs = [{"text": "ctx", "score": 0.9}]
    client.create_rag_observation(
        trace_id=str(TRACE_ID),
        question="q",
        answer="a",
        contexts=ctxs,
        model="gpt-4o",
        latency_ms=12,
        usage={"total_tokens": 3},
        reference_answer="ref",
        metadata={"k": "v"},
        judge="heuristic",
    )
    assert json.loads(responses.calls[0].request.body) == {
        "question": "q",
        "answer": "a",
        "contexts": ctxs,
        "auto_evaluate": False,
        "model": "gpt-4o",
        "latency_ms": 12,
        "usage": {"total_tokens": 3},
        "reference_answer": "ref",
        "metadata": {"k": "v"},
        "judge": "heuristic",
    }


@responses.activate
def test_response_mapping(client):
    responses.post(URL, json=_obs(), status=201)
    obs = client.create_rag_observation(TRACE_ID, "q", "a", ["ctx"])
    assert isinstance(obs, RAGObservationData)
    assert obs.rag_observation_id == OBS_ID
    assert obs.trace_id == TRACE_ID
    assert obs.contexts == [{"text": "ctx"}]
    assert obs.model == "gpt-4o"
    assert obs.latency_ms == 12
    assert obs.usage == {"total_tokens": 3}
    assert obs.reference_answer == "ref"
    assert obs.metadata == {"k": "v"}
    assert obs.evaluation_status == "skipped"
    assert obs.created_at.year == 2026
    assert obs.evaluations == []


@responses.activate
def test_auto_evaluate(client):
    responses.post(
        URL, json=_obs([_eval("relevance", 0.8), _eval("faithfulness", 0.5)], "completed"),
        status=201,
    )
    obs = client.create_rag_observation(TRACE_ID, "q", "a", ["ctx"], auto_evaluate=True)
    assert json.loads(responses.calls[0].request.body)["auto_evaluate"] is True
    assert obs.evaluation_status == "completed"
    assert len(obs.evaluations) == 2
    ev = obs.evaluations[0]
    assert isinstance(ev, RAGEvaluationResultData)
    assert ev.metric == "relevance"
    assert ev.score == 0.8
    assert ev.rag_observation_id == OBS_ID
    assert ev.span_id is None
    assert ev.source == "auto"
    assert ev.evaluator == "heuristic"
    assert ev.judge_version == "v1"
    assert ev.status == "completed"


@responses.activate
def test_error_raises_tracelens_error(client):
    responses.post(URL, json={"detail": "Trace not found"}, status=404)
    with pytest.raises(TraceLensError) as exc:
        client.create_rag_observation(TRACE_ID, "q", "a", ["ctx"])
    assert exc.value.status_code == 404
    assert exc.value.detail == "Trace not found"
