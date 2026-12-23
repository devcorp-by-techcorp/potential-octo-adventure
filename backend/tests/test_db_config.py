"""Tests for the canonical MongoDB configuration resolver (no legacy aliases)."""

from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from motor.core import AgnosticClientSession
from pymongo.errors import DuplicateKeyError, OperationFailure

import db as db_module


def test_mongo_uri_reads_canonical_variable(monkeypatch):
    monkeypatch.setenv(
        "MONGODB_URI", "mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true"
    )
    assert db_module._mongo_uri() == "mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true"


def test_mongo_uri_rejects_legacy_alias(monkeypatch):
    """Only MONGODB_URI is honoured — the legacy MONGO_URL alias is not."""
    monkeypatch.delenv("MONGODB_URI", raising=False)
    monkeypatch.setenv("MONGO_URL", "mongodb://legacy.example:27017")
    with pytest.raises(RuntimeError, match="MONGODB_URI"):
        db_module._mongo_uri()


def test_mongo_uri_validates_scheme(monkeypatch):
    monkeypatch.setenv("MONGODB_URI", "postgres://nope")
    with pytest.raises(RuntimeError, match="mongodb"):
        db_module._mongo_uri()


def test_database_name_prefers_env_then_uri_path(monkeypatch):
    monkeypatch.setenv("MONGODB_DB_NAME", "configured_db")
    assert (
        db_module._database_name("mongodb+srv://u:p@cluster.mongodb.net/from_uri")
        == "configured_db"
    )

    monkeypatch.delenv("MONGODB_DB_NAME")
    assert db_module._database_name("mongodb+srv://u:p@cluster.mongodb.net/from_uri") == "from_uri"


def test_database_name_rejects_legacy_alias(monkeypatch):
    """The legacy DB_NAME alias is not honoured."""
    monkeypatch.delenv("MONGODB_DB_NAME", raising=False)
    monkeypatch.setenv("DB_NAME", "legacy_db")
    with pytest.raises(RuntimeError, match="MONGODB_DB_NAME"):
        db_module._database_name("mongodb+srv://u:p@cluster.mongodb.net/?retryWrites=true")


def test_default_app_name_appended_without_overwriting():
    from pymongo.uri_parser import parse_uri

    uri = db_module._with_default_app_name("mongodb://127.0.0.1:27017", "App")
    assert parse_uri(uri)["options"]["appname"] == "App"
    assert (
        db_module._with_default_app_name(
            "mongodb+srv://u:p@cluster.mongodb.net/?retryWrites=true", "App"
        )
        == "mongodb+srv://u:p@cluster.mongodb.net/?retryWrites=true&appName=App"
    )
    assert (
        db_module._with_default_app_name(
            "mongodb+srv://u:p@cluster.mongodb.net/?appName=Existing", "App"
        )
        == "mongodb+srv://u:p@cluster.mongodb.net/?appName=Existing"
    )


def test_positive_integer_options_validated(monkeypatch):
    monkeypatch.setenv("MONGODB_MAX_POOL_SIZE", "12")
    assert db_module._client_options()["maxPoolSize"] == 12

    monkeypatch.setenv("MONGODB_MAX_POOL_SIZE", "0")
    with pytest.raises(RuntimeError, match="greater than zero"):
        db_module._client_options()


@pytest.fixture
def transactions(monkeypatch):
    """Run Motor's own retry loop without a server, on a clock the test moves."""
    clock = SimpleNamespace(now=1000.0, committed=0)
    monkeypatch.setattr("time.monotonic", lambda: clock.now)

    class Session:
        in_transaction = False
        with_transaction = AgnosticClientSession.with_transaction

        @asynccontextmanager
        async def start_transaction(self, *args):
            self.in_transaction = True
            yield

        async def abort_transaction(self):
            self.in_transaction = False

        async def commit_transaction(self):
            self.in_transaction = False
            clock.committed += 1

    @asynccontextmanager
    async def session():
        yield Session()

    async def start_session():
        return session()

    clock.database = SimpleNamespace(client=SimpleNamespace(start_session=start_session))
    return clock


def transient():
    return OperationFailure(
        "private-db-diagnostic", code=112,
        details={"errorLabels": ["TransientTransactionError"]},
    )


async def test_transaction_starts_no_attempt_after_ten_seconds(transactions):
    started = []

    async def write(session):
        started.append(transactions.now)
        transactions.now += 4
        raise transient()

    with pytest.raises(HTTPException) as refused:
        await db_module.transaction(transactions.database, write)
    assert refused.value.status_code == 503
    assert refused.value.detail == "Studio access is temporarily unavailable. Please try again."
    # The next attempt would start at 1012 s, two seconds after the limit.
    assert started == [1000, 1004, 1008] and transactions.committed == 0


async def test_transaction_retries_conflicts_within_the_limit(transactions):
    attempts = 0

    async def write(session):
        nonlocal attempts
        attempts += 1
        transactions.now += 1
        if attempts < 5:
            raise transient()
        return "saved"

    assert await db_module.transaction(transactions.database, write) == "saved"
    assert attempts == 5 and transactions.committed == 1


async def test_duplicate_key_retries_share_the_ten_second_limit(transactions):
    attempts = 0

    async def write(session):
        nonlocal attempts
        attempts += 1
        transactions.now += 11
        raise DuplicateKeyError("private-db-diagnostic")

    with pytest.raises(HTTPException) as refused:
        await db_module.transaction(transactions.database, write)
    assert refused.value.status_code == 503 and attempts == 1
