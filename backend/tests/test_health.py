"""Tests for the liveness and DB-readiness health endpoints."""

import logging

import pytest

import db as db_module


async def test_health_liveness(client):
    """GET /api/health returns a 200 liveness payload."""
    response = await client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["name"] == "Studio Suite API"
    assert "environment" in body


async def test_health_db_reports_connected(client):
    """GET /api/health/db reports a connected status against the in-memory DB."""
    response = await client.get("/api/health/db")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "status": "connected"}


async def test_health_db_reports_status_when_unreachable(client, monkeypatch):
    """The DB probe reports a status object instead of crashing when DB is down."""

    def _boom():
        raise RuntimeError("no database configured")

    # Force the resolver to fail as if the database were unreachable.
    monkeypatch.setattr(db_module, "get_database", _boom)

    response = await client.get("/api/health/db")
    assert response.status_code == 200
    assert response.json() == {"ok": False, "status": "unreachable"}


async def test_health_db_hides_error_message_and_logs_class_name(client, monkeypatch, caplog):
    """A driver error message may name hosts, so only its class name is logged."""
    secret = "fake-secret-host.internal:27017"

    def _boom():
        raise RuntimeError(f"cannot reach {secret}")

    monkeypatch.setattr(db_module, "get_database", _boom)
    caplog.set_level(logging.WARNING, logger="studio-suite")

    response = await client.get("/api/health/db")
    assert response.status_code == 200
    assert response.json() == {"ok": False, "status": "unreachable"}
    assert secret not in response.text
    assert secret not in caplog.text
    assert "RuntimeError" in caplog.text


@pytest.mark.parametrize("path", ["/api/health", "/api/health/db", "/api/ready"])
async def test_health_endpoints_are_json(client, path):
    """Both health endpoints return JSON objects."""
    response = await client.get(path)
    assert response.headers["content-type"].startswith("application/json")
    assert isinstance(response.json(), dict)


async def test_readiness_connected(client):
    response = await client.get("/api/ready")
    assert response.status_code == 200
    assert response.json() == {"ok": True}
    assert response.headers["cache-control"] == "no-store"


async def test_readiness_unavailable_is_503_and_redacted(client, monkeypatch):
    def unavailable():
        raise RuntimeError("private database connection details")

    monkeypatch.setattr(db_module, "get_database", unavailable)
    response = await client.get("/api/ready")
    assert response.status_code == 503
    assert response.json() == {"ok": False}
    assert response.headers["cache-control"] == "no-store"


async def test_startup_logs_real_database_name(monkeypatch, caplog):
    """The startup log names the database the API actually uses."""
    from server import create_app, lifespan

    caplog.set_level(logging.INFO, logger="studio-suite")
    async with lifespan(create_app()):
        expected = db_module.get_database().name
    assert f"MongoDB connection verified (database={expected})" in caplog.text
