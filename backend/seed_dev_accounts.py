"""Development-only seed: one staff account and one client account with an enquiry.

Refuses to run when ENVIRONMENT=production. Everything goes through the real paths:
staff are provisioned as ``staff.py`` does, and the client is enrolled by a public
enquiry, a staff-issued invitation and invitation acceptance. Passwords are read
from an interactive terminal, never argv or the environment.

A re-run finishes whatever an earlier run left undone and changes nothing else: it never
overwrites a password, and it uses only an enquiry or client account that this seed created.
"""

import argparse
import asyncio
import getpass
import os
import sys
import warnings
from datetime import date, timedelta
from uuid import uuid4

from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError, PyMongoError

from config import get_settings

STAFF, ENQUIRY = "staff account", "enquiry"
CLIENT, ACCESS = "client account", "client access to the enquiry"
DAYS_AHEAD = 120
# What the seed's own enquiry says; with its date, this is how a re-run recognises it.
DETAILS = {"name": "Dev Client", "event_type": "Wedding", "collection": "signature"}
LEFT_BLANK = {"phone": "", "venue": "", "message": ""}

# server, db and staff are imported only after the production refusal: importing server
# builds the app, which fails noisily (or worse, connects) under a production configuration.


def refuse_production():
    # Read the raw environment first: a production Settings object may itself fail to build.
    if os.environ.get("ENVIRONMENT", "").strip().lower() == "production":
        raise RuntimeError("seed_dev_accounts.py refuses to run when ENVIRONMENT=production.")
    try:
        production = get_settings().is_production
    except ValidationError:
        raise RuntimeError("Settings are invalid; refusing to seed.") from None
    if production:
        raise RuntimeError("seed_dev_accounts.py refuses to run when ENVIRONMENT=production.")


def _check(response, step):
    if response.status_code >= 400:
        raise RuntimeError(f"Seed step '{step}' failed with HTTP {response.status_code}.")
    return response


async def _find_client(database, email):
    """Return the client account and its access to an enquiry that still exists, if any."""
    identity = await database.client_identities.find_one({"email": email})
    if identity:
        async for grant in database.client_access.find({"client_id": identity["_id"]}):
            if await database.booking_requests.find_one({"_id": grant["enquiry_id"]}, {"_id": 1}):
                return identity, grant
    return identity, None


async def _find_enquiry(database, email):
    """Return the id of the enquiry an earlier run sent, or None.

    It must match in every field, blanks included, and its date must be the seed's distance
    from the day it was sent (a day either way, as the two dates may be in different zones).
    """
    from auth import normalize_email

    async for item in database.booking_requests.find({**DETAILS, **LEFT_BLANK}).sort("created_at"):
        ahead = date.fromisoformat(item["preferred_date"]) - item["created_at"].date()
        if normalize_email(item["email"]) == email and abs(ahead.days - DAYS_AHEAD) <= 1:
            return item["_id"]
    return None


def _check_sign_in(response, role):
    if response.status_code == 401:
        raise RuntimeError(
            f"The {role} password does not match the existing {role} account, or the account is "
            "disabled. This seed never changes an existing account's password."
        )
    return _check(response, f"{role} sign-in")


async def seed(staff_email, staff_password, client_email, client_password, staff_name="Dev Staff"):
    """Create whatever is missing of the two accounts, the enquiry and the client's access to it.

    Returns ``created`` and ``existing`` (what this run made, and what it found and left alone)
    and ``enquiry_id``: the enquiry this run gave the client access to, or None if it had access.
    """
    refuse_production()
    import server
    from auth import normalize_email
    from db import get_database
    from staff import change_staff

    database = get_database()
    client_email = normalize_email(client_email)
    identity, grant = await _find_client(database, client_email)
    if identity and not grant and identity["name"] != DETAILS["name"]:
        raise RuntimeError(
            "The client account was not created by this seed and has no enquiry. It was left "
            "alone and nothing was created. Use another --client-email."
        )
    created, existing = [], []
    try:
        await change_staff("provision", staff_email, staff_name, staff_password)
        created.append(STAFF)
    except DuplicateKeyError:
        existing.append(STAFF)  # Keep its password.
    if grant:
        access = ACCESS + (" (since revoked)" if grant.get("revoked_at") else "")
        existing += [ENQUIRY, CLIENT, access]
        return {"enquiry_id": None, "created": created, "existing": existing}
    enquiry_id = await _find_enquiry(database, client_email)
    existing += [ENQUIRY] * bool(enquiry_id) + [CLIENT] * bool(identity)
    transport = ASGITransport(app=server.create_app())
    try:
        async with AsyncClient(transport=transport, base_url="http://seed.invalid") as http:
            enquiry_id = await _finish(
                http,
                (staff_email, staff_password),
                (client_email, client_password),
                enquiry_id,
                bool(identity),
                created,
            )
    except RuntimeError as exc:
        done = f" Created before that: {', '.join(created)}." if created else ""
        raise RuntimeError(f"{exc}{done} Run the seed again to finish.") from None
    return {"enquiry_id": enquiry_id, "created": created, "existing": existing}


async def _finish(http, staff, client, enquiry_id, enrolled, created):
    """Do the missing steps through the API, adding each finished thing to ``created``.

    Existing accounts sign in first, so a wrong password stops the run before it adds a record.
    """
    headers = {"Origin": get_settings().auth_origin_list()[0]}
    login = await http.post(
        "/api/auth/login", headers=headers, json={"email": staff[0], "password": staff[1]}
    )
    staff_headers = {**headers, "X-CSRF-Token": _check_sign_in(login, "staff").json()["csrf_token"]}
    acceptance = {"password": client[1]}
    if enrolled:
        # An existing account accepts while signed in, and its password is not sent again.
        login = await http.post(
            "/api/auth/client/login",
            headers=headers,
            json={"email": client[0], "password": client[1]},
        )
        headers["X-CSRF-Token"] = _check_sign_in(login, "client").json()["csrf_token"]
        acceptance = {}
    if not enquiry_id:
        enquiry_id = str(uuid4())
        _check(
            await http.post(
                "/api/bookings",
                json={
                    **DETAILS,
                    "email": client[0],
                    "preferred_date": (date.today() + timedelta(days=DAYS_AHEAD)).isoformat(),
                    "consent": True,
                    "request_id": enquiry_id,
                },
            ),
            "public enquiry",
        )
        created.append(ENQUIRY)
    # An earlier run's unused invitation can't be reused, because only its hash is stored. Issuing
    # a new one withdraws it.
    invitation = _check(
        await http.post(
            f"/api/studio/enquiries/{enquiry_id}/client-invitations",
            headers=staff_headers,
            json={},
        ),
        "invitation",
    )
    token = invitation.json()["link"].split("#")[1]
    _check(
        await http.post(
            "/api/auth/client/invitations/accept",
            headers=headers,
            json={"token": token, **acceptance},
        ),
        "invitation acceptance",
    )
    created += [ACCESS] if enrolled else [CLIENT, ACCESS]
    return enquiry_id


def _password(label):
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            first = getpass.getpass(f"{label} password (12–1024 characters): ")
            if first != getpass.getpass(f"Confirm {label} password: "):
                raise ValueError("Passwords did not match.")
        except getpass.GetPassWarning:
            raise ValueError("Secure terminal password entry is unavailable.") from None
    return first


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staff-email", default="staff@example.test")
    parser.add_argument("--client-email", default="client@example.test")
    args = parser.parse_args()
    try:
        refuse_production()
        if not sys.stdin.isatty():
            raise ValueError("Use an interactive terminal to read passwords securely.")
        staff_password = _password("Staff")
        client_password = _password("Client")
        result = asyncio.run(
            seed(args.staff_email, staff_password, args.client_email, client_password)
        )
    except (PyMongoError, RuntimeError, ValueError, EOFError, KeyboardInterrupt) as exc:
        print(str(exc) or "Cancelled.", file=sys.stderr)
        return 1
    finally:
        if "db" in sys.modules:
            sys.modules["db"].close_database_client()
    if result["created"]:
        print(f"Created: {', '.join(result['created'])}.")
    if result["existing"]:
        print(f"Already there, unchanged: {', '.join(result['existing'])}.")
    if not result["created"]:
        print("Nothing was missing; nothing was changed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
