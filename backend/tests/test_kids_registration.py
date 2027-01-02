"""Kids organisations and parents' registrations: consent defaults, codes, retries and privacy."""

import asyncio
import os
from uuid import uuid4

import pytest

import entry
import kids_registration
from db import get_database
from tests.test_auth import ORIGIN, login
from tests.test_auth import staff as staff_fixture

pytestmark = pytest.mark.skipif(
    not os.environ.get("TEST_MONGODB_URI"), reason="Requires real MongoDB replica set"
)
STAFF = "/api/studio/kids/organisations"
PUBLIC = "/api/kids/registrations"
OFF = dict.fromkeys(("portrait", "group", "sibling", "yearbook", "marketing"), False)


@pytest.fixture
async def headers(client):
    entry._buckets.clear()
    await get_database().kids_registrations.create_index("children.uid", unique=True)
    await get_database().kids_organisations.create_index("code", unique=True)
    await staff_fixture.__wrapped__()
    session = await login(client)
    assert session.status_code == 200
    yield {"Origin": ORIGIN, "X-CSRF-Token": session.json()["csrf_token"]}
    entry._buckets.clear()


async def make_school(client, headers, *groups, opened=True, name="Test School"):
    body = {"id": str(uuid4()), "name": name, "type": "Primary school"}
    school = (await client.post(STAFF, headers=headers, json=body)).json()
    for group in groups or ("Prep A",):
        saved = await client.put(
            f"{STAFF}/{school['id']}/groups/{uuid4()}",
            headers=headers,
            json={"name": group, "kind": "Class", "lead": "Test Teacher", "lead_role": "Teacher"},
        )
        assert saved.status_code == 200, saved.text
        school = saved.json()
    if opened:
        school = (await set_open(client, headers, school, True)).json()
    return school


async def set_open(client, headers, school, value):
    return await client.patch(
        f"{STAFF}/{school['id']}",
        headers=headers,
        json={"expected_revision": school["revision"], "registration_open": value},
    )


def child(school, first="Alex", group=0, **consent):
    return {
        "group_id": school["groups"][group]["id"],
        "first": first,
        "last": "Example",
        "year": "Prep",
        "consent": consent,
    }


def registration(school, *children, **values):
    return {
        "request_id": str(uuid4()),
        "code": school["code"],
        "guardian": {"name": "Pat Example", "email": "pat@example.test", "phone": ""},
        "children": list(children) or [child(school)],
        "attested": True,
        **values,
    }


async def test_a_new_organisation_is_closed_and_its_code_reveals_nothing(client, headers):
    school = await make_school(client, headers, opened=False)
    assert school["registration_open"] is False and school["registered"] == 0
    closed = await client.post(PUBLIC + "/code", json={"code": school["code"]})
    unknown = await client.post(PUBLIC + "/code", json={"code": "ILK-222222"})
    assert closed.status_code == unknown.status_code == 404
    assert closed.json() == unknown.json()
    refused = await client.post(PUBLIC, json=registration(school))
    assert refused.status_code == 404
    assert await get_database().kids_registrations.count_documents({}) == 0


async def test_registrations_cannot_open_without_a_group(client, headers):
    body = {"id": str(uuid4()), "name": "Empty Club", "type": "Sports club"}
    school = (await client.post(STAFF, headers=headers, json=body)).json()
    assert (await client.post(STAFF, headers=headers, json=body)).json() == school
    assert (await set_open(client, headers, school, True)).status_code == 409


async def test_a_code_works_however_it_is_typed_and_shows_only_the_form(client, headers):
    school = await make_school(client, headers)
    await client.post(PUBLIC, json=registration(school))
    client.cookies.clear()
    code = school["code"]
    for typed in (code, code.lower(), f" {code.replace('-', ' ')} ", code.removeprefix("ILK-")):
        found = await client.post(PUBLIC + "/code", json={"code": typed})
        assert found.status_code == 200, typed
        assert set(found.json()) == {"name", "type", "code", "groups"}
    assert found.headers["cache-control"] == "no-store"


async def test_consent_is_off_unless_given_and_staff_see_the_choices(client, headers):
    school = await make_school(client, headers)
    body = registration(
        school, child(school, portrait=True, sibling=True), child(school, "Sam"),
        second_guardian={"name": "Kim Example"},
    )
    saved = await client.post(PUBLIC, json=body)
    assert saved.status_code == 200, saved.text
    first, second = saved.json()["children"]
    # Sibling photos need linked siblings, and nobody linked them.
    assert first["consent"] == OFF | {"portrait": True} and second["consent"] == OFF
    assert first["uid"] != second["uid"] and saved.json()["siblings_linked"] is False
    page = (await client.get(f"{STAFF}/{school['id']}/registrations")).json()
    [item] = page["items"]
    assert item["children"] == saved.json()["children"]
    assert item["guardian"]["email"] == "pat@example.test"
    assert item["second_guardian"] == {"name": "Kim Example", "email": ""}
    assert item["consent_version"] == kids_registration.CONSENT_VERSION
    [listed] = (await client.get(STAFF)).json()["items"]
    assert listed["registered"] == 2


async def test_siblings_link_in_one_form_and_across_two(client, headers):
    school = await make_school(client, headers)
    body = registration(school, child(school, sibling=True), child(school, "Sam"),
                        link_siblings=True)
    both = (await client.post(PUBLIC, json=body)).json()
    assert both["siblings_linked"] and both["children"][0]["consent"]["sibling"]

    alone = registration(school, link_siblings=True)
    assert (await client.post(PUBLIC, json=alone)).json()["siblings_linked"] is False
    later = registration(school, child(school, "Lou"), link_siblings=True,
                         previous_id=alone["request_id"])
    assert (await client.post(PUBLIC, json=later)).json()["siblings_linked"] is True
    # A retry of the first form still succeeds after the link changed its record.
    assert (await client.post(PUBLIC, json=alone)).json()["siblings_linked"] is True
    families = [
        item["family_id"] async for item in get_database().kids_registrations.find(
            {"_id": {"$in": [alone["request_id"], later["request_id"]]}}
        )
    ]
    assert families == [alone["request_id"]] * 2
    # Staff see the whole family on each registration, even one listed on another page.
    page = (await client.get(f"{STAFF}/{school['id']}/registrations?limit=1")).json()
    assert [item["id"] for item in page["items"]] == [later["request_id"]]
    assert [item["first"] for item in page["items"][0]["family"]] == ["Alex", "Lou"]


async def test_siblings_never_link_across_organisations(client, headers):
    school = await make_school(client, headers)
    other = await make_school(client, headers, name="Other School")
    first = registration(school)
    await client.post(PUBLIC, json=first)
    crossed = registration(other, link_siblings=True, previous_id=first["request_id"])
    assert (await client.post(PUBLIC, json=crossed)).status_code == 409
    borrowed = registration(other, child(school))
    assert (await client.post(PUBLIC, json=borrowed)).status_code == 409
    assert await get_database().kids_registrations.count_documents({}) == 1


async def test_a_retry_saves_once_even_after_registrations_close(client, headers):
    school = await make_school(client, headers)
    body = registration(school)
    results = await asyncio.gather(*[client.post(PUBLIC, json=body) for _ in range(3)])
    assert [r.status_code for r in results] == [200] * 3
    assert results[0].json() == results[1].json() == results[2].json()
    assert (await set_open(client, headers, school, False)).status_code == 200
    assert (await client.post(PUBLIC, json=body)).json() == results[0].json()
    changed = {**body, "guardian": {**body["guardian"], "name": "Someone Else"}}
    assert (await client.post(PUBLIC, json=changed)).status_code == 409
    assert (await client.post(PUBLIC, json=registration(school))).status_code == 404
    assert await get_database().kids_registrations.count_documents({}) == 1


async def test_a_number_already_in_use_is_replaced(client, headers, monkeypatch):
    school = await make_school(client, headers)
    numbers = iter([["IK-111111"], ["IK-111111"], ["IK-222222"]])
    monkeypatch.setattr(kids_registration, "child_numbers", lambda count: next(numbers))
    uids = [
        (await client.post(PUBLIC, json=registration(school))).json()["children"][0]["uid"]
        for _ in range(2)
    ]
    assert uids == ["IK-111111", "IK-222222"]


@pytest.mark.parametrize(
    "values",
    [
        {"attested": False}, {"children": []}, {"unknown": 1}, {"previous_id": "nope"},
        {"guardian": {"name": "Secret Name", "email": "bad"}},
    ],
)
async def test_invalid_details_are_refused_and_never_echoed(client, headers, values):
    school = await make_school(client, headers)
    refused = await client.post(PUBLIC, json={**registration(school), **values})
    assert refused.status_code == 422
    assert refused.json() == {"detail": "Please check the registration details."}
    text_consent = registration(school, child(school) | {"consent": {"portrait": "yes"}})
    assert (await client.post(PUBLIC, json=text_consent)).status_code == 422
    assert await get_database().kids_registrations.count_documents({}) == 0


async def test_guessing_codes_is_limited(client, headers):
    tries = [await client.post(PUBLIC + "/code", json={"code": "ILK-222222"}) for _ in range(11)]
    assert [r.status_code for r in tries] == [404] * 10 + [429]


async def test_groups_can_be_corrected_and_removed_only_while_unused(client, headers):
    school = await make_school(client, headers, "Prep A", "Prep B")
    used, unused = school["groups"]
    await client.post(PUBLIC, json=registration(school))
    path = f"{STAFF}/{school['id']}/groups/"
    # A group's photo time is saved on its own, so it is not part of the details.
    details = {k: v for k, v in used.items() if k not in ("id", "photo_slot")}
    renamed = details | {"name": "Prep Red"}
    edited = (await client.put(path + used["id"], headers=headers, json=renamed)).json()
    assert [g["name"] for g in edited["groups"]] == ["Prep Red", "Prep B"]
    assert edited["registered"] == 1
    assert (await client.delete(path + used["id"], headers=headers)).status_code == 409
    after = await client.delete(path + unused["id"], headers=headers)
    assert [g["id"] for g in after.json()["groups"]] == [used["id"]]
    # Opening from a stale screen is refused.
    assert (await set_open(client, headers, school, False)).status_code == 409


async def test_expected_numbers_and_photo_times_stay_with_the_group(client, headers):
    school = await make_school(client, headers, "3B")
    group = school["groups"][0]
    assert (group["expected"], group["photo_slot"]) == (None, None)
    path = f"{STAFF}/{school['id']}/groups/{group['id']}"
    details = {"name": "3B", "kind": "Class", "lead": "Test Teacher", "lead_role": "Teacher"}
    nine = {"time": "09:00", "minutes": 20}
    ten = {"time": "10:00", "minutes": 20}

    async def slot(previous, value):
        body = {"previous": previous, "slot": value}
        return await client.put(path + "/photo-slot", headers=headers, json=body)

    assert (await slot(None, nine)).status_code == 409  # no photo day yet
    day = {"label": "Photo day", "date": "2027-03-04", "status": "Confirmed"}
    await save_photo_day(client, headers, school, day)
    assert (await slot(None, nine)).json()["groups"][0]["photo_slot"] == nine
    # A second person who never saw 9:00 does not replace it; sending the same time again is fine.
    assert (await slot(None, ten)).status_code == 409
    assert (await slot(None, nine)).status_code == 200
    # Changing the details keeps the time, and an older app that sends no number keeps the number.
    saved = await client.put(path, headers=headers, json=details | {"expected": 24})
    assert saved.json()["groups"][0]["photo_slot"] == nine
    saved = (await client.put(path, headers=headers, json=details | {"lead": "New Teacher"})).json()
    assert (saved["groups"][0]["expected"], saved["groups"][0]["lead"]) == (24, "New Teacher")
    cleared = await client.put(path, headers=headers, json=details | {"expected": None})
    assert cleared.json()["groups"][0]["expected"] is None
    # Parents never see the number expected or the schedule.
    shown = (await client.post(PUBLIC + "/code", json={"code": school["code"]})).json()
    assert set(shown["groups"][0]) == {"id", "name", "kind", "lead", "lead_role"}
    assert (await slot(nine, None)).json()["groups"][0]["photo_slot"] is None
    missing = path.replace(group["id"], str(uuid4())) + "/photo-slot"
    body = {"previous": None, "slot": nine}
    assert (await client.put(missing, headers=headers, json=body)).status_code == 404


@pytest.mark.parametrize(
    "slot",
    [
        {"time": "24:00", "minutes": 20},
        {"time": "9:00", "minutes": 20},
        {"time": "09:00", "minutes": 0},
        {"time": "23:50", "minutes": 20},
    ],
)
async def test_an_invalid_photo_time_is_refused(client, headers, slot):
    school = await make_school(client, headers)
    path = f"{STAFF}/{school['id']}/groups/{school['groups'][0]['id']}/photo-slot"
    body = {"previous": None, "slot": slot}
    assert (await client.put(path, headers=headers, json=body)).status_code == 422


async def test_a_group_saved_before_numbers_and_times_still_loads(client, headers):
    school = await make_school(client, headers)
    await get_database().kids_organisations.update_one(
        {"_id": school["id"]},
        {"$unset": {"groups.0.expected": "", "groups.0.photo_slot": ""}},
    )
    group = (await client.get(STAFF)).json()["items"][0]["groups"][0]
    assert (group["expected"], group["photo_slot"]) == (None, None)


async def test_registrations_of_one_group(client, headers):
    school = await make_school(client, headers, "Prep A", "Prep B")
    for first, group in (("One", 0), ("Two", 1), ("Three", 0)):
        body = registration(school, child(school, first, group))
        assert (await client.post(PUBLIC, json=body)).status_code == 200
    path = f"{STAFF}/{school['id']}/registrations"
    params = {"group_id": school["groups"][0]["id"], "limit": 1}
    page = (await client.get(path, params=params)).json()
    rest = (await client.get(path, params=params | {"after": page["next_cursor"]})).json()
    names = [item["children"][0]["first"] for item in page["items"] + rest["items"]]
    assert names == ["Three", "One"] and rest["next_cursor"] is None


async def test_registrations_page_newest_first(client, headers):
    school = await make_school(client, headers)
    for first in ("One", "Two", "Three"):
        await client.post(PUBLIC, json=registration(school, child(school, first)))
    path = f"{STAFF}/{school['id']}/registrations"
    page = (await client.get(path, params={"limit": 2})).json()
    rest = (await client.get(path, params={"limit": 2, "after": page["next_cursor"]})).json()
    names = [item["children"][0]["first"] for item in page["items"] + rest["items"]]
    assert names == ["Three", "Two", "One"] and rest["next_cursor"] is None


async def test_staff_routes_need_a_staff_session(client, headers):
    school = await make_school(client, headers)
    body = {"id": str(uuid4()), "name": "X", "type": "Y"}
    assert (await client.post(STAFF, json=body)).status_code == 403
    client.cookies.clear()
    assert (await client.get(STAFF)).status_code == 401
    assert (await client.get(f"{STAFF}/{school['id']}/registrations")).status_code == 401
    assert (await client.post(STAFF, headers=headers, json=body)).status_code == 401
    assert (await set_open(client, headers, school, False)).status_code == 401


async def test_a_class_cannot_be_removed_while_a_child_is_being_registered_in_it(
    client, headers, monkeypatch
):
    school = await make_school(client, headers, "Prep A", "Prep B")
    real, removals = kids_registration.open_organisation, []

    async def pause_after_reading(database, code, session=None):
        item = await real(database, code, session)
        if not removals:
            url = f"{STAFF}/{school['id']}/groups/{school['groups'][0]['id']}"
            removals.append(asyncio.create_task(client.delete(url, headers=headers)))
            await asyncio.sleep(0.5)
        return item

    monkeypatch.setattr(kids_registration, "open_organisation", pause_after_reading)
    saved = await client.post(PUBLIC, headers={"Origin": ORIGIN}, json=registration(school))
    removed = await removals[0]
    assert (saved.status_code, removed.status_code) == (200, 409), removed.text


async def test_many_parents_can_register_at_one_school_at_once(client, headers, monkeypatch):
    school = await make_school(client, headers)
    monkeypatch.setattr(kids_registration, "limit", lambda *args: None)
    sent = [
        client.post(PUBLIC, headers={"Origin": ORIGIN}, json=registration(school))
        for _ in range(25)
    ]
    answers = await asyncio.gather(*sent)
    assert [answer.status_code for answer in answers] == [200] * 25


async def save_photo_day(client, headers, school, photo_day):
    return await client.put(
        f"{STAFF}/{school['id']}/photo-day",
        headers=headers,
        json={"expected_revision": school["revision"], "photo_day": photo_day},
    )


async def test_a_photo_day_is_saved_changed_and_removed(client, headers):
    school = await make_school(client, headers)
    assert school["photo_day"] is None
    day = {"label": "Whole-school photo day", "date": "2027-03-04", "status": "Pencilled"}
    saved = await save_photo_day(client, headers, school, day)
    assert saved.json()["photo_day"] == day | {"stage": "booked", "expected_children": None}
    # A second person's older copy never overwrites the first.
    assert (await save_photo_day(client, headers, school, None)).status_code == 409
    later = day | {"status": "Confirmed", "stage": "editing", "expected_children": 120}
    saved = await save_photo_day(client, headers, saved.json(), later)
    assert saved.json()["photo_day"] == later
    listed = (await client.get(STAFF)).json()["items"]
    assert [item["photo_day"] for item in listed] == [later]
    removed = await save_photo_day(client, headers, saved.json(), None)
    assert removed.json()["photo_day"] is None
    stored = await get_database().kids_organisations.find_one({"_id": school["id"]})
    actions = [event["action"] for event in stored["history"]]
    assert actions[-3:] == ["photo_day_saved", "photo_day_saved", "photo_day_removed"]


@pytest.mark.parametrize(
    "values",
    [{"date": "2027-02-30"}, {"label": " "}, {"stage": "done"}, {"expected_children": 0}],
)
async def test_an_invalid_photo_day_is_refused(client, headers, values):
    school = await make_school(client, headers)
    day = {"label": "Photo day", "date": "2027-03-04", "status": "Confirmed"} | values
    assert (await save_photo_day(client, headers, school, day)).status_code == 422


async def test_an_organisation_saved_before_photo_days_still_loads(client, headers):
    school = await make_school(client, headers)
    await get_database().kids_organisations.update_one(
        {"_id": school["id"]}, {"$unset": {"photo_day": ""}}
    )
    assert (await client.get(STAFF)).json()["items"][0]["photo_day"] is None


async def test_registered_children_are_counted_in_each_group(client, headers):
    school = await make_school(client, headers, "Prep A", "Prep B", "Prep C")
    body = registration(school, child(school), child(school, "Sam", 1), child(school, "Jo", 1))
    assert (await client.post(PUBLIC, headers={"Origin": ORIGIN}, json=body)).status_code == 200
    listed = (await client.get(STAFF)).json()["items"][0]
    first, second, _ = (group["id"] for group in listed["groups"])
    assert listed["registered"] == 3
    assert listed["registered_by_group"] == {first: 1, second: 2}
