"""Tests for TRACELENS_DEMO_READ_ONLY middleware."""

from unittest.mock import MagicMock

import pytest
from sqlalchemy import func, select

from app.config import get_settings
from app.middleware.demo_read_only import DEMO_READ_ONLY_MESSAGE
from app.models.trace import Trace
from app.routes import traces as traces_routes

ALLOWED_ORIGIN = "http://localhost:3000"


@pytest.fixture
def enable_demo_read_only(monkeypatch):
    monkeypatch.setattr(get_settings(), "tracelens_demo_read_only", True)
    yield
    monkeypatch.setattr(get_settings(), "tracelens_demo_read_only", False)


def test_demo_read_only_blocks_post_before_handler(client, enable_demo_read_only, monkeypatch):
    handler = MagicMock(side_effect=AssertionError("handler must not run"))
    monkeypatch.setattr(traces_routes, "create_trace", handler)

    resp = client.post("/v1/traces", json={"name": "demo.blocked"})
    assert resp.status_code == 403
    assert resp.json()["detail"] == DEMO_READ_ONLY_MESSAGE
    handler.assert_not_called()


@pytest.mark.parametrize("method", ["PUT", "PATCH", "DELETE"])
def test_demo_read_only_blocks_other_write_methods(client, enable_demo_read_only, method):
    resp = client.request(method, "/v1/traces")
    assert resp.status_code == 403
    assert resp.json()["detail"] == DEMO_READ_ONLY_MESSAGE


def test_demo_read_only_allows_get(client, enable_demo_read_only):
    assert client.get("/healthz").status_code == 200
    assert client.get("/v1/traces").status_code == 200


def test_demo_read_only_allows_head_and_options(client, enable_demo_read_only):
    # HEAD/OPTIONS must pass the demo gate (routes may still return 405 if unsupported).
    assert client.head("/healthz").status_code != 403
    assert client.options("/v1/traces").status_code != 403


def test_normal_mode_allows_ingestion(client, db):
    assert get_settings().tracelens_demo_read_only is False
    resp = client.post("/v1/traces", json={"name": "sdk.ingest.ok"})
    assert resp.status_code == 201
    count = db.scalar(select(func.count()).select_from(Trace))
    assert count == 1


def test_demo_blocked_post_includes_cors_headers(client, enable_demo_read_only):
    resp = client.post(
        "/v1/traces",
        json={"name": "demo.cors"},
        headers={"Origin": ALLOWED_ORIGIN},
    )
    assert resp.status_code == 403
    assert resp.json()["detail"] == DEMO_READ_ONLY_MESSAGE
    assert resp.headers.get("access-control-allow-origin") == ALLOWED_ORIGIN


def test_demo_preflight_options_succeeds_with_cors(client, enable_demo_read_only):
    resp = client.options(
        "/v1/traces",
        headers={
            "Origin": ALLOWED_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == ALLOWED_ORIGIN
    allow_methods = resp.headers.get("access-control-allow-methods", "")
    assert "POST" in allow_methods


def test_demo_get_with_origin_still_works(client, enable_demo_read_only):
    resp = client.get("/v1/traces", headers={"Origin": ALLOWED_ORIGIN})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == ALLOWED_ORIGIN