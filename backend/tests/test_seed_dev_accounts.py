"""The development seed enrols real accounts through the real API paths."""

import pytest

import seed_dev_accounts
from auth import digest, now, password_hash
from clients import change_client
from db import get_database
from entry import _buckets
from tests.test_studio_enquiries import record

STAFF_EMAIL = "seed-staff@example.test"
STAFF_PASSWORD = "seed-staff-test-password"
CLIENT_EMAIL = "seed-client@example.test"
CLIENT_PASSWORD = "seed-client-test-password"


async def test_seed_creates_staff_and_client_through_real_paths(client):
    _buckets.clear()
    result = await seed_dev_accounts.seed(
        STAFF_EMAIL, STAFF_PASSWORD, CLIENT_EMAIL, CLIENT_PASSWORD
    )
    staff = await client.post(
        "/api/auth/token", json={"email": STAFF_EMAIL, "password": STAFF_PASSWORD}
    )
    assert staff.status_code == 200 and staff.json()["identity"]["email"] == STAFF_EMAIL
    enrolled = await client.post(
        "/api/auth/client/token", json={"email": CLIENT_EMAIL, "password": CLIENT_PASSWORD}
    )
    assert enrolled.status_code == 200
    identity = await get_database().client_identities.find_one({"email": CLIENT_EMAIL})
    assert identity["role"] == "client"
    grant = await get_database().client_access.find_one({"client_id": identity["_id"]})
    assert grant["enquiry_id"] == result["enquiry_id"]
    enquiry = await get_database().booking_requests.find_one({"_id": result["enquiry_id"]})
    assert enquiry["email"] == CLIENT_EMAIL
    # Re-running is safe and creates no second account or grant.
    again = await seed_dev_accounts.seed(STAFF_EMAIL, STAFF_PASSWORD, CLIENT_EMAIL, CLIENT_PASSWORD)
    assert again["enquiry_id"] is None
    assert await get_database().client_identities.count_documents({}) == 1
    assert await get_database().client_access.count_documents({}) == 1


async def test_seed_refuses_production(monkeypatch):
    from config import get_settings

    monkeypatch.setenv("ENVIRONMENT", "production")
    get_settings.cache_clear()
    with pytest.raises(RuntimeError, match="production"):
        await seed_dev_accounts.seed(STAFF_EMAIL, STAFF_PASSWORD, CLIENT_EMAIL, CLIENT_PASSWORD)
    assert await get_database().staff_identities.count_documents({}) == 0


ARGS = (STAFF_EMAIL, STAFF_PASSWORD, CLIENT_EMAIL, CLIENT_PASSWORD)
STAFF, ENQUIRY = "staff account", "enquiry"
CLIENT, ACCESS = "client account", "client access to the enquiry"
SEEDED = ("staff_identities", "client_identities", "booking_requests", "client_access")


def stopping_after(step):
    """A ``_check`` that dies straight after one step succeeds, as a killed process would."""
    real = seed_dev_accounts._check

    def check(response, current):
        real(response, current)
        if current == step:
            raise KeyboardInterrupt
        return response

    return check


async def snapshot():
    """Every record in the database, so "changes nothing" means nothing at all."""
    database = get_database()
    names = sorted(await database.list_collection_names())
    return {name: await database[name].find().sort("_id", 1).to_list(None) for name in names}


async def counts():
    return [await get_database()[name].count_documents({}) for name in SEEDED]


async def client_sees_one_enquiry(client, enquiry_id):
    token = await client.post(
        "/api/auth/client/token", json={"email": CLIENT_EMAIL, "password": CLIENT_PASSWORD}
    )
    assert token.status_code == 200
    page = await client.get(
        "/api/client/enquiries", headers={"Authorization": f"Bearer {token.json()['token']}"}
    )
    return [item["id"] for item in page.json()["items"]] == [enquiry_id]


@pytest.mark.parametrize(
    ("step", "existing", "created"),
    [
        ("staff sign-in", [STAFF], [ENQUIRY, CLIENT, ACCESS]),
        ("public enquiry", [STAFF, ENQUIRY], [CLIENT, ACCESS]),
        ("invitation", [STAFF, ENQUIRY], [CLIENT, ACCESS]),
        ("invitation acceptance", [STAFF, ENQUIRY, CLIENT, ACCESS], []),
    ],
)
async def test_rerun_finishes_a_stopped_run(client, monkeypatch, step, existing, created):
    _buckets.clear()
    with monkeypatch.context() as patched:
        patched.setattr(seed_dev_accounts, "_check", stopping_after(step))
        with pytest.raises(KeyboardInterrupt):
            await seed_dev_accounts.seed(*ARGS)
    before = await snapshot()
    result = await seed_dev_accounts.seed(*ARGS)
    assert await counts() == [1, 1, 1, 1]
    assert result["existing"] == existing and result["created"] == created
    enquiry = await get_database().booking_requests.find_one({})
    assert result["enquiry_id"] == (enquiry["_id"] if created else None)
    assert (await get_database().staff_identities.find_one({}))["password_hash"] == before[
        "staff_identities"
    ][0]["password_hash"]
    assert await client_sees_one_enquiry(client, enquiry["_id"])


async def test_complete_rerun_changes_nothing(client):
    _buckets.clear()
    first = await seed_dev_accounts.seed(*ARGS)
    assert first["created"] == [STAFF, ENQUIRY, CLIENT, ACCESS] and first["existing"] == []
    before = await snapshot()
    # Other passwords and another case of the same address: still nothing to do, nothing changed.
    again = await seed_dev_accounts.seed(
        STAFF_EMAIL.upper(), "another-staff-password", CLIENT_EMAIL.upper(), "another-password-1"
    )
    assert again == {
        "enquiry_id": None,
        "created": [],
        "existing": [STAFF, ENQUIRY, CLIENT, ACCESS],
    }
    assert await snapshot() == before


async def test_revoked_access_is_not_restored(client):
    _buckets.clear()
    await seed_dev_accounts.seed(*ARGS)
    await get_database().client_access.update_one({}, {"$set": {"revoked_at": now()}})
    before = await snapshot()
    result = await seed_dev_accounts.seed(*ARGS)
    assert await snapshot() == before
    assert result["created"] == []
    assert result["existing"] == [STAFF, ENQUIRY, CLIENT, f"{ACCESS} (since revoked)"]


async def test_client_without_an_enquiry_gets_one_and_keeps_its_password(client):
    """The case the old seed never repaired: the client account exists, the enquiry does not."""
    _buckets.clear()
    await seed_dev_accounts.seed(*ARGS)
    database = get_database()
    for name in ("booking_requests", "client_access", "client_invitations"):
        await database[name].delete_many({})
    identity = await database.client_identities.find_one({})
    result = await seed_dev_accounts.seed(*ARGS)
    assert await counts() == [1, 1, 1, 1]
    assert result["existing"] == [STAFF, CLIENT] and result["created"] == [ENQUIRY, ACCESS]
    after = await database.client_identities.find_one({})
    assert after["_id"] == identity["_id"]
    assert after["password_hash"] == identity["password_hash"]
    assert await client_sees_one_enquiry(client, result["enquiry_id"])


@pytest.mark.parametrize("wrong", ["staff", "client"])
async def test_wrong_password_stops_before_anything_is_created(client, wrong):
    _buckets.clear()
    await seed_dev_accounts.seed(*ARGS)
    database = get_database()
    for name in ("booking_requests", "client_access", "client_invitations"):
        await database[name].delete_many({})
    before = await snapshot()
    passwords = [STAFF_PASSWORD, CLIENT_PASSWORD]
    passwords[wrong == "client"] = "not-the-password-used"
    with pytest.raises(RuntimeError, match=f"{wrong} password .*never changes"):
        await seed_dev_accounts.seed(STAFF_EMAIL, passwords[0], CLIENT_EMAIL, passwords[1])
    after = await snapshot()
    for name in ("staff_identities", "client_identities", "booking_requests"):
        assert after.get(name, []) == before.get(name, [])


async def test_failure_reports_what_was_created(client, monkeypatch):
    _buckets.clear()
    real = seed_dev_accounts._check

    def check(response, step):
        if step == "invitation":
            response.status_code = 503
        return real(response, step)

    monkeypatch.setattr(seed_dev_accounts, "_check", check)
    with pytest.raises(RuntimeError) as failure:
        await seed_dev_accounts.seed(*ARGS)
    assert "'invitation' failed with HTTP 503" in str(failure.value)
    assert f"Created before that: {STAFF}, {ENQUIRY}." in str(failure.value)


async def test_records_the_seed_did_not_create_are_left_alone(client):
    """Someone's own enquiry from the same address is neither used nor counted as the seed's."""
    _buckets.clear()
    database = get_database()
    own = record(7, email=CLIENT_EMAIL, name="Dev Client")
    await database.booking_requests.insert_one(dict(own))
    before = await database.booking_requests.find_one({"_id": own["_id"]})
    result = await seed_dev_accounts.seed(*ARGS)
    assert result["enquiry_id"] != own["_id"]
    assert await database.booking_requests.find_one({"_id": own["_id"]}) == before
    assert await database.client_invitations.count_documents({"enquiry_id": own["_id"]}) == 0
    assert await database.client_access.count_documents({"enquiry_id": own["_id"]}) == 0


async def test_a_client_account_the_seed_did_not_create_is_refused(client):
    await get_database().client_identities.insert_one(
        {
            "_id": digest("someone"),
            "email": CLIENT_EMAIL,
            "name": "Someone Real",
            "role": "client",
            "enabled": True,
            "password_hash": password_hash(CLIENT_PASSWORD),
            "auth_version": "v1",
        }
    )
    before = await snapshot()
    with pytest.raises(RuntimeError, match="not created by this seed"):
        await seed_dev_accounts.seed(*ARGS)
    assert await snapshot() == before


async def test_a_disabled_client_is_reported_not_changed(client):
    _buckets.clear()
    await seed_dev_accounts.seed(*ARGS)
    await change_client("disable", CLIENT_EMAIL)
    before = await snapshot()
    assert (await seed_dev_accounts.seed(*ARGS))["created"] == []
    assert await snapshot() == before


def test_command_prints_what_it_did(monkeypatch, capsys):
    outcomes = iter(
        [
            {"enquiry_id": "x", "created": [CLIENT, ACCESS], "existing": [STAFF, ENQUIRY]},
            {"enquiry_id": None, "created": [], "existing": [STAFF, ENQUIRY, CLIENT, ACCESS]},
        ]
    )

    async def outcome(*args):
        return next(outcomes)

    monkeypatch.setattr(seed_dev_accounts, "seed", outcome)
    monkeypatch.setattr(seed_dev_accounts, "_password", lambda label: "typed-in-a-terminal")
    monkeypatch.setattr("sys.stdin.isatty", lambda: True)
    monkeypatch.setattr("sys.argv", ["seed_dev_accounts.py"])
    assert seed_dev_accounts.main() == 0
    assert capsys.readouterr().out.splitlines() == [
        f"Created: {CLIENT}, {ACCESS}.",
        f"Already there, unchanged: {STAFF}, {ENQUIRY}.",
    ]
    assert seed_dev_accounts.main() == 0
    assert capsys.readouterr().out.splitlines() == [
        f"Already there, unchanged: {STAFF}, {ENQUIRY}, {CLIENT}, {ACCESS}.",
        "Nothing was missing; nothing was changed.",
    ]
