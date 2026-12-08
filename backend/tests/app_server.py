"""Test-only backend for the app web build: real isolated MongoDB, seeded identities, no email."""

import hashlib
import json
import os
import secrets
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import uvicorn
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pymongo import MongoClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["OPENAI_API_KEY"] = "integration-test-key"
os.environ["RESEND_API_KEY"] = ""
os.environ["ENVIRONMENT"] = "test"
os.environ["MONGODB_URI"] = os.environ["BROWSER_MONGODB_URI"]
os.environ["MONGODB_DB_NAME"] = "studio_suite_app_test"
os.environ["AUTH_ALLOWED_ORIGINS"] = os.environ["APP_TEST_ORIGIN"]
os.environ["CORS_ORIGINS"] = os.environ["AUTH_ALLOWED_ORIGINS"]
os.environ["CORS_ORIGIN_REGEX"] = ""
os.environ["AUTH_SESSION_SECONDS"] = "28800"

import auth  # noqa: E402
import client_auth  # noqa: E402
from auth import digest, normalize_email, password_hash  # noqa: E402
from bookings import TRANSITIONS, State  # noqa: E402
from config import Settings, get_settings  # noqa: E402

# Empty provider placeholders must not fall through to a developer's .env.
Settings.model_config["env_file"] = None

from server import app  # noqa: E402

DB_NAME = "studio_suite_app_test"
PASSWORD = "app-test-password"
# The fixture client ("app-client"). Its id is a UUID, as every enrolled client's is: the contact
# and grant routes take and return client ids as UUIDs.
FIXTURE_CLIENT = "0a9c11e7-0000-4000-8000-000000000001"

# The suites sign in far more often than the real 5-per-email budget allows.
for module in (auth, client_auth):
    original = module.throttle

    async def relaxed(database, kind, value, limit, collection=None, _original=original):
        args = (database, kind, value, 100_000)
        return await (_original(*args, collection) if collection else _original(*args))

    module.throttle = relaxed

with MongoClient(os.environ["MONGODB_URI"]) as mongo:
    mongo.drop_database(DB_NAME)
    db = mongo[DB_NAME]
    db.staff_identities.insert_one(
        {
            "_id": "app-staff",
            "email": "staff@example.test",
            "name": "App Staff",
            "role": "staff",
            "enabled": True,
            "password_hash": password_hash(PASSWORD),
            "auth_version": "fixture-v1",
        }
    )
    db.client_identities.insert_one(
        {
            "_id": FIXTURE_CLIENT,
            "email": "client@example.test",
            "name": "App Client",
            "role": "client",
            "enabled": True,
            "password_hash": password_hash(PASSWORD),
            "auth_version": "fixture-v1",
        }
    )


@app.post("/__test/expire-sessions")
async def expire_sessions():
    """Test-only (this file, never the real app): put every staff and client session in the past."""
    past = {"$set": {"expires_at": datetime.now(UTC) - timedelta(seconds=1)}}
    with MongoClient(os.environ["MONGODB_URI"]) as mongo:
        for name in ("staff_sessions", "client_sessions"):
            mongo[DB_NAME][name].update_many({}, past)
    return {"ok": True}


@app.get("/__test/session-count")
async def session_count():
    """Test-only (this file, never the real app): active staff and client session counts.

    Active means not revoked and not expired. Expired sessions are left out on purpose: the TTL
    index on ``expires_at`` deletes them on MongoDB's background sweep (every 60 s by default),
    so counting them made the result change whenever a sweep ran mid-check, for example after
    ``/__test/expire-sessions``.
    """
    active = {"revoked_at": None, "expires_at": {"$gt": datetime.now(UTC)}}
    with MongoClient(os.environ["MONGODB_URI"]) as mongo:
        counts = {
            name: mongo[DB_NAME][name + "_sessions"].count_documents(active)
            for name in ("staff", "client")
        }
    return counts


STUDIO_COLLECTIONS = ("booking_requests", "bookings", "client_access", "client_invitations")
FIXTURE_STAFF = "app-staff"
# The forward path a booking takes through PATCH /api/studio/bookings/{id}.
FORWARD = ["planning", "confirmed", "preparation", "shoot", "gallery_preparation", "delivered"]


class FixtureEnquiry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1)
    email: str | None = None
    preferred_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    event_type: str = "Wedding"
    collection: str = "signature"
    # Any string, so legacy triage values can be seeded.
    studio_status: str = "new"


class FixtureBooking(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enquiry: int = Field(ge=0)
    state: State
    scheduled_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


class FixtureGrant(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enquiry: int = Field(ge=0)


class StudioFixture(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enquiries: list[FixtureEnquiry] = []
    bookings: list[FixtureBooking] = []
    grants: list[FixtureGrant] = []


def millis(value):
    """BSON keeps milliseconds; trim so returned and stored times agree (as bookings.py does)."""
    return value.replace(microsecond=value.microsecond // 1000 * 1000)


def state_path(state):
    """The transitions the real PATCH route would have recorded to reach ``state``."""
    if state == "cancelled":
        steps = [("planning", "cancelled")]
    else:
        index = FORWARD.index(state)
        steps = list(zip(FORWARD[:index], FORWARD[1 : index + 1], strict=True))
    assert all(to in TRANSITIONS[source] for source, to in steps)
    return steps


def enquiry_document(item, index, created_at):
    """The field set ``entry.book()`` writes for a public enquiry."""
    details = {
        "name": item.name,
        "email": item.email or f"enquiry{index + 1}@example.test",
        "phone": "",
        "event_type": item.event_type,
        "preferred_date": item.preferred_date,
        "collection": item.collection,
        "venue": "",
        "message": "",
        "consent": True,
    }
    return {
        "_id": str(uuid4()),
        **details,
        "payload_hash": hashlib.sha256(json.dumps(details, sort_keys=True).encode()).hexdigest(),
        "state": "awaiting_studio_confirmation",
        "created_at": created_at,
        "reference": f"IS-{uuid4().hex[:12].upper()}",
        # RESEND_API_KEY is empty here, so book() would record this.
        "notification_state": "not_configured",
        "studio_status": item.studio_status,
        "studio_note": "",
        "studio_revision": 0,
        "studio_updated_at": None,
        "studio_updated_by": None,
    }


def booking_document(item, enquiry, created_at):
    """The field set ``bookings.create_booking`` writes, moved on as PATCH would move it."""
    history = [{"from": None, "to": "planning", "actor_id": FIXTURE_STAFF, "at": created_at}]
    history += [
        {"from": source, "to": to, "actor_id": FIXTURE_STAFF, "at": created_at}
        for source, to in state_path(item.state)
    ]
    return {
        "_id": str(uuid4()),
        "source_enquiry_id": enquiry["_id"],
        "reference": enquiry["reference"],
        "client_name": enquiry["name"],
        "event_type": enquiry["event_type"],
        "scheduled_date": item.scheduled_date,
        "location": enquiry.get("venue", ""),
        "staff_note": "",
        "state": item.state,
        "revision": len(history) - 1,
        "created_at": created_at,
        "updated_at": created_at,
        "history": history,
    }


def grant_documents(enquiry, client, granted_at):
    """The accepted invitation and grant ``client_access.accept`` leaves for an existing client."""
    invitation_id = str(uuid4())
    invitation = {
        "_id": invitation_id,
        "enquiry_id": enquiry["_id"],
        "email": normalize_email(client["email"]),
        "generation": 1,
        "token_hash": digest(secrets.token_urlsafe(32)),
        "status": "accepted",
        "issued_by": FIXTURE_STAFF,
        "created_at": granted_at,
        "expires_at": granted_at + timedelta(seconds=get_settings().client_invitation_seconds),
        "cleanup_at": granted_at + timedelta(days=14),
        "accepted_by": client["_id"],
        "accepted_at": granted_at,
        "enrolled": False,
    }
    grant = {
        "_id": str(uuid4()),
        "client_id": client["_id"],
        "enquiry_id": enquiry["_id"],
        "created_at": enquiry["created_at"],
        "granted_at": granted_at,
        "invitation_id": invitation_id,
        "access_checks": 1,
        "revoked_at": None,
        "revoked_by": None,
        "history": [
            {
                "action": "granted",
                "invitation_id": invitation_id,
                "actor_id": client["_id"],
                "at": granted_at,
            }
        ],
    }
    return invitation, grant


@app.post("/__test/studio-reset")
async def studio_reset():
    """Test-only (this file, never the real app): empty the studio enquiry and booking data."""
    with MongoClient(os.environ["MONGODB_URI"]) as mongo:
        for name in STUDIO_COLLECTIONS:
            mongo[DB_NAME][name].delete_many({})
    return {"ok": True}


@app.post("/__test/studio-fixture")
async def studio_fixture(body: StudioFixture):
    """Test-only (this file, never the real app): seed enquiries, bookings and client grants.

    Each document carries the field set its real write path produces. Enquiries are created one
    millisecond apart in body order, so the last one is the newest. Bookings and grants name their
    enquiry by its index in ``enquiries``; grants are for the fixture client
    (``client@example.test``, id ``FIXTURE_CLIENT``).
    """
    count = len(body.enquiries)
    if any(item.enquiry >= count for item in [*body.bookings, *body.grants]):
        raise HTTPException(422, "A booking or grant names an enquiry index that does not exist.")
    for name, items in (("booking", body.bookings), ("grant", body.grants)):
        # The real paths keep one booking per enquiry and one grant per client and enquiry.
        if len({item.enquiry for item in items}) != len(items):
            raise HTTPException(422, f"Each enquiry can have at most one fixture {name}.")
    start = millis(datetime.now(UTC))
    enquiries = [
        enquiry_document(item, index, start + timedelta(milliseconds=index))
        for index, item in enumerate(body.enquiries)
    ]
    current = start + timedelta(milliseconds=count)
    with MongoClient(os.environ["MONGODB_URI"]) as mongo:
        db = mongo[DB_NAME]
        client = db.client_identities.find_one({"_id": FIXTURE_CLIENT})
        bookings = [
            booking_document(item, enquiries[item.enquiry], current + timedelta(milliseconds=index))
            for index, item in enumerate(body.bookings)
        ]
        grants = [grant_documents(enquiries[item.enquiry], client, current) for item in body.grants]
        if enquiries:
            db.booking_requests.insert_many(enquiries)
        if bookings:
            db.bookings.insert_many(bookings)
        for invitation, grant in grants:
            db.client_invitation_heads.update_one(
                {"_id": invitation["enquiry_id"]}, {"$inc": {"generation": 1}}, upsert=True
            )
            db.client_invitations.insert_one(invitation)
            db.client_access.insert_one(grant)
            db.client_identities.update_one(
                {"_id": client["_id"]}, {"$inc": {"access_revision": 1}}
            )
    return {
        "enquiries": [{"id": item["_id"], "reference": item["reference"]} for item in enquiries],
        "bookings": [{"id": item["_id"]} for item in bookings],
        "grants": [{"id": grant["_id"]} for _, grant in grants],
    }


if __name__ == "__main__":
    port = int(os.environ.get("APP_TEST_BACKEND_PORT", "8000"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning", access_log=False)
