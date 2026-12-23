"""MongoDB connection — lazy, validated, canonical env names only.

The Motor client is created on first use (not at import) so the FastAPI app can be
imported before any environment variables are present, and a missing variable
raises a clear error at use-time rather than an opaque failure at import.

Canonical environment variables (no legacy aliases):

* ``MONGODB_URI``     — the Atlas/Railway driver connection string.
* ``MONGODB_DB_NAME`` — the application database name.
"""

import logging
import os
import time
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo.errors import DuplicateKeyError
from pymongo.read_concern import ReadConcern
from pymongo.write_concern import WriteConcern

logger = logging.getLogger("studio-suite")

DEFAULT_APP_NAME = "studio-suite"
DEFAULT_MAX_POOL_SIZE = 20
DEFAULT_SERVER_SELECTION_TIMEOUT_MS = 10000
TRANSACTION_RETRY_SECONDS = 10

_client: AsyncIOMotorClient | None = None
_db: AsyncIOMotorDatabase | None = None


def _optional_positive_int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise RuntimeError(f"Environment variable {name!r} must be an integer.") from exc
    if value <= 0:
        raise RuntimeError(f"Environment variable {name!r} must be greater than zero.")
    return value


def _mongo_uri() -> str:
    """Resolve and validate the MongoDB connection string from ``MONGODB_URI``."""
    uri = (os.environ.get("MONGODB_URI") or "").strip()
    if not uri:
        raise RuntimeError(
            "Required environment variable 'MONGODB_URI' is not set. "
            "Configure it on the service (see README.md)."
        )
    if not (uri.startswith("mongodb://") or uri.startswith("mongodb+srv://")):
        raise RuntimeError(
            "MONGODB_URI must start with 'mongodb://' or 'mongodb+srv://'. "
            "Copy the driver connection string from MongoDB Atlas/Railway."
        )
    return uri


def _database_name(uri: str) -> str:
    """Resolve the database name from ``MONGODB_DB_NAME`` or the URI path."""
    name = (os.environ.get("MONGODB_DB_NAME") or "").strip()
    if name:
        return name

    uri_db = urlsplit(uri).path.lstrip("/").strip()
    if uri_db:
        return uri_db

    raise RuntimeError(
        "Required environment variable 'MONGODB_DB_NAME' is not set, and no "
        "database name was present in MONGODB_URI. Configure it on the service "
        "(see README.md)."
    )


def _with_default_app_name(uri: str, app_name: str) -> str:
    """Append ``appName`` to the URI when it is not already set.

    MongoDB records ``appName`` in connection metadata, which makes Atlas/Railway
    logs and connection troubleshooting much easier.
    """
    parsed = urlsplit(uri)
    query = parse_qsl(parsed.query, keep_blank_values=True)
    if any(key.lower() == "appname" for key, _ in query):
        return uri
    query.append(("appName", app_name))
    return urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path or "/", urlencode(query), parsed.fragment)
    )


def _client_options() -> dict:
    """Return Motor/PyMongo options tuned for hosted Railway deployments."""
    return {
        "serverSelectionTimeoutMS": _optional_positive_int(
            "MONGODB_SERVER_SELECTION_TIMEOUT_MS", DEFAULT_SERVER_SELECTION_TIMEOUT_MS
        ),
        "connectTimeoutMS": _optional_positive_int("MONGODB_CONNECT_TIMEOUT_MS", 10000),
        "socketTimeoutMS": _optional_positive_int("MONGODB_SOCKET_TIMEOUT_MS", 20000),
        "maxPoolSize": _optional_positive_int("MONGODB_MAX_POOL_SIZE", DEFAULT_MAX_POOL_SIZE),
        "uuidRepresentation": "standard",
    }


def get_database() -> AsyncIOMotorDatabase:
    """Return the application database, creating the client on first call."""
    global _client, _db
    if _db is None:
        uri = _mongo_uri()
        app_name = (os.environ.get("MONGODB_APP_NAME", "").strip() or DEFAULT_APP_NAME)
        _client = AsyncIOMotorClient(
            _with_default_app_name(uri, app_name),
            **_client_options(),
        )
        _db = _client[_database_name(uri)]
    return _db


async def transaction(database, callback):
    """Run callback in a transaction, starting no attempt after TRANSACTION_RETRY_SECONDS.

    The driver retries for two minutes, but the website stops waiting after 15 seconds and
    the app after 20. Without this limit a write could be saved long after the person was
    told that it failed. An attempt that has already started is not cut short.
    """
    deadline = time.monotonic() + TRANSACTION_RETRY_SECONDS

    async def attempt_in_time(session):
        if time.monotonic() >= deadline:
            raise HTTPException(
                503, "Studio access is temporarily unavailable. Please try again."
            )
        return await callback(session)

    # A unique-index conflict between different invitations enrolling the same
    # email can require a fresh snapshot. No partially written outcome escapes.
    for attempt in range(3):
        try:
            async with await database.client.start_session() as session:
                return await session.with_transaction(
                    attempt_in_time,
                    read_concern=ReadConcern("snapshot"),
                    write_concern=WriteConcern("majority"),
                    max_commit_time_ms=10000,
                )
        except DuplicateKeyError:
            if attempt == 2:
                raise HTTPException(
                    409, "Access changed. Sign in and check your enquiries."
                ) from None


async def check_database_connection() -> dict:
    """Probe MongoDB connectivity and return a minimal status object.

    The result is ``{"ok": True, "status": "connected"}`` or
    ``{"ok": False, "status": "unreachable"}``. It carries no database name,
    pool settings or driver error text, because the health routes are public.
    The exception's class name alone is logged at warning level.

    This never raises: a missing variable or an unreachable database is reported
    as a status so the readiness endpoint stays available instead of returning a 500.
    """
    try:
        database = get_database()
        await database.client.admin.command("ping")
    except Exception as exc:
        # A health probe must report problems, never crash the service. Log only the
        # class name: driver messages can contain host names.
        logger.warning("Database health check failed (%s)", type(exc).__name__)
        return {"ok": False, "status": "unreachable"}

    return {"ok": True, "status": "connected"}


def close_database_client() -> None:
    """Close the cached Motor client during app shutdown/tests."""
    global _client, _db
    if _client is not None:
        _client.close()
    _client = None
    _db = None
