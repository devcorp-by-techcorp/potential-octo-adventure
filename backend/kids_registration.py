"""Illuminate Kids: organisations, their linking codes, and parents' registrations.

Staff add an organisation and its classes, then open registrations. A parent with the linking code
registers each child and chooses consent. Every consent option is off unless the parent turned it
on, and an organisation that is not open looks the same as a code that does not exist.

A linking code admits a parent to the form; it never shows who else has registered. A child's
number (IK-123456) identifies a record for people. It is short and guessable, so it must never
grant access to anything.
"""

import hashlib
import json
import re
import secrets
from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)
from pymongo import ReturnDocument

from auth import database_errors, fence_staff_write, require_staff, require_staff_write
from db import get_database, transaction
from entry import limit

public_router = APIRouter(prefix="/api/kids/registrations")
staff_router = APIRouter(prefix="/api/studio/kids/organisations")

# No 0/O or 1/I/L: codes are read from paper and typed on phones.
CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
CODE_LENGTH = 6
MAX_GROUPS = 200
MAX_CHILDREN = 10
# Raise this whenever the wording of the consent options changes (apps/mobile/src/data/kids.ts,
# TIERS), so every stored choice can be matched to the words the parent agreed to.
CONSENT_VERSION = 1
NOT_OPEN = (
    "That code doesn't match an open registration. "
    "Check the code from your organisation and try again."
)
CHANGED = "This organisation changed. Review its latest version before saving."

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
OptionalText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]
Code = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Switch = Annotated[bool, Field(strict=True)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Consent(Input):
    portrait: Switch = False
    group: Switch = False
    sibling: Switch = False
    yearbook: Switch = False
    marketing: Switch = False


class SecondGuardian(Input):
    name: Name
    email: str = Field(default="", max_length=254)

    @field_validator("email")
    @classmethod
    def email_valid(cls, value):
        value = value.strip()
        if value and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Provide a valid email address")
        return value


class Guardian(SecondGuardian):
    email: str = Field(min_length=3, max_length=254)
    phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] = ""


class ChildInput(Input):
    group_id: UUID
    first: Name
    last: Name
    year: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""
    consent: Consent


class CodeInput(Input):
    code: Code


class RegistrationInput(CodeInput):
    request_id: UUID
    guardian: Guardian
    second_guardian: SecondGuardian | None = None
    children: list[ChildInput] = Field(min_length=1, max_length=MAX_CHILDREN)
    link_siblings: Switch = False
    # An earlier registration made in the same visit, whose children may be linked as siblings.
    previous_id: UUID | None = None
    attested: Literal[True]


class GroupInput(Input):
    name: Name
    kind: Literal["Class", "Team", "Group"]
    lead: Name
    lead_role: OptionalText = ""


class PublicGroup(GroupInput):
    """What a parent with the code sees: never how many are expected, nor the schedule."""

    id: UUID


class GroupDetails(GroupInput):
    expected: Annotated[int, Field(ge=1, le=1_000, strict=True)] | None = None


class PhotoSlot(Input):
    """When a group is photographed, on its organisation's photo day. Melbourne clock time."""

    time: Annotated[str, StringConstraints(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
    minutes: int = Field(ge=1, le=600, strict=True)

    @model_validator(mode="after")
    def ends_the_same_day(self):
        hours, minutes = map(int, self.time.split(":"))
        if hours * 60 + minutes + self.minutes > 24 * 60:
            raise ValueError("The session must end on the same day")
        return self


class PhotoSlotUpdate(Input):
    # What the person saving last saw, so nobody's change is replaced without being noticed.
    previous: PhotoSlot | None
    # Null takes the time away.
    slot: PhotoSlot | None


class Group(GroupDetails):
    id: UUID
    photo_slot: PhotoSlot | None = None


class OrganisationInput(Input):
    id: UUID
    name: Name
    type: Name
    contact_name: OptionalText = ""
    contact_role: OptionalText = ""


class OrganisationUpdate(Input):
    expected_revision: int = Field(ge=0, strict=True)
    registration_open: Switch


class PhotoDay(Input):
    label: Name
    date: date
    status: Literal["Pencilled", "Confirmed"]
    # "Registrations open" is not a stage: the app shows it from registration_open.
    stage: Literal["booked", "shoot_day", "editing", "galleries_live"] = "booked"
    expected_children: Annotated[int, Field(ge=1, le=10_000, strict=True)] | None = None


class PhotoDayUpdate(Input):
    expected_revision: int = Field(ge=0, strict=True)
    # Null takes the photo day away.
    photo_day: PhotoDay | None


class Organisation(OrganisationInput):
    code: str
    registration_open: bool
    groups: list[Group]
    revision: int
    registered: int
    # Children registered in each group, by group ID. A group with none is left out.
    registered_by_group: dict[UUID, int]
    photo_day: PhotoDay | None
    created_at: datetime
    updated_at: datetime


class OrganisationList(BaseModel):
    items: list[Organisation]


class PublicOrganisation(BaseModel):
    name: str
    type: str
    code: str
    groups: list[PublicGroup]


class RegisteredChild(BaseModel):
    uid: str
    group_id: UUID
    first: str
    last: str
    year: str
    consent: Consent


class Receipt(BaseModel):
    id: UUID
    siblings_linked: bool
    children: list[RegisteredChild]


class Sibling(BaseModel):
    uid: str
    first: str
    last: str


class Registration(Receipt):
    guardian: Guardian
    second_guardian: SecondGuardian | None
    family_id: UUID | None
    # Every child of the linked family, these ones included. Empty unless siblings are linked.
    family: list[Sibling]
    consent_version: int
    created_at: datetime


class RegistrationPage(BaseModel):
    items: list[Registration]
    next_cursor: UUID | None


def timestamp():
    current = datetime.now(UTC)
    return current.replace(microsecond=current.microsecond // 1000 * 1000)


def new_code():
    return "ILK-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(value):
    """Accept a code typed without its prefix or hyphen, in any case."""
    letters = re.sub(r"[^0-9A-Z]", "", value.upper())
    return "ILK-" + letters.removeprefix("ILK")


def child_numbers(count):
    """Different numbers within one registration; the unique index covers the rest."""
    numbers = set()
    while len(numbers) < count:
        numbers.add(f"IK-{secrets.randbelow(900_000) + 100_000}")
    return list(numbers)


def public_organisation(item, by_group=None):
    counted = ("id", "registered", "registered_by_group")
    # Organisations saved before photo days existed have no photo_day.
    fields = {
        key: item.get(key) if key == "photo_day" else item[key]
        for key in Organisation.model_fields
        if key not in counted
    }
    for key in ("created_at", "updated_at"):
        fields[key] = fields[key].replace(tzinfo=UTC)
    by_group = by_group or {}
    return {
        **fields,
        "id": item["_id"],
        "registered": sum(by_group.values()),
        "registered_by_group": by_group,
    }


def public_registration(item, family=()):
    fields = {
        key: item[key]
        for key in Registration.model_fields
        if key not in ("id", "siblings_linked", "family")
    }
    fields["created_at"] = fields["created_at"].replace(tzinfo=UTC)
    return {
        **fields,
        "id": item["_id"],
        "siblings_linked": item["family_id"] is not None,
        "family": family,
    }


async def open_organisation(database, code, session=None):
    query = {"code": normalize_code(code), "registration_open": True}
    if session:
        # Counting the registration here makes it conflict with staff closing the organisation
        # or removing a class at the same moment, so one of the two starts again.
        item = await database.kids_organisations.find_one_and_update(
            query, {"$inc": {"registration_checks": 1}}, session=session
        )
    else:
        item = await database.kids_organisations.find_one(query)
    if not item:
        raise HTTPException(404, NOT_OPEN)
    return item


@public_router.post("/code", response_model=PublicOrganisation)
async def check_code(body: CodeInput, request: Request):
    limit(request, "kids-code", 10)
    with database_errors():
        item = await open_organisation(get_database(), body.code)
    shown = PublicGroup.model_fields
    groups = [{key: group[key] for key in shown} for group in item["groups"]]
    return {**item, "groups": groups}


@public_router.post("", response_model=Receipt)
async def register(body: RegistrationInput, request: Request):
    limit(request, "kids-registration", 6)
    database = get_database()
    details = body.model_dump(mode="json", exclude={"request_id"})
    details["code"] = normalize_code(body.code)
    payload_hash = hashlib.sha256(json.dumps(details, sort_keys=True).encode()).hexdigest()

    async def write(session):
        key = str(body.request_id)
        # A retry of a saved registration succeeds, even if registrations have closed since.
        existing = await database.kids_registrations.find_one({"_id": key}, session=session)
        if existing:
            if existing["payload_hash"] != payload_hash:
                raise HTTPException(
                    409,
                    "An earlier version of this registration was saved without these changes. "
                    "Email enquiries@illuminatekids.com.au to correct it.",
                )
            return public_registration(existing)
        organisation = await open_organisation(database, body.code, session)
        groups = {group["id"] for group in organisation["groups"]}
        if any(child["group_id"] not in groups for child in details["children"]):
            raise HTTPException(
                409, "The classes have changed. Enter your code again to see the latest list."
            )
        family_id = None
        if body.link_siblings and body.previous_id:
            previous = await database.kids_registrations.find_one(
                {"_id": str(body.previous_id), "organisation_id": organisation["_id"]},
                session=session,
            )
            if not previous:
                raise HTTPException(409, "The earlier registration could not be found.")
            family_id = previous["family_id"] or previous["_id"]
            await database.kids_registrations.update_one(
                {"_id": previous["_id"]}, {"$set": {"family_id": family_id}}, session=session
            )
        elif body.link_siblings and len(body.children) > 1:
            family_id = key
        children = [
            {
                **child,
                "uid": uid,
                # Sibling photos need linked siblings.
                "consent": child["consent"]
                | {"sibling": child["consent"]["sibling"] and family_id is not None},
            }
            for child, uid in zip(
                details["children"], child_numbers(len(body.children)), strict=True
            )
        ]
        item = {
            "_id": key,
            "organisation_id": organisation["_id"],
            "payload_hash": payload_hash,
            "guardian": details["guardian"],
            "second_guardian": details["second_guardian"],
            "children": children,
            "family_id": family_id,
            "consent_version": CONSENT_VERSION,
            "attested": True,
            "created_at": timestamp(),
        }
        await database.kids_registrations.insert_one(item, session=session)
        return public_registration(item)

    with database_errors():
        # A number already in use fails the unique index; transaction() tries again with new ones.
        return await transaction(database, write)


async def registered_counts(database, organisation_ids):
    """{organisation ID: {group ID: children registered}}"""
    rows = database.kids_registrations.aggregate(
        [
            {"$match": {"organisation_id": {"$in": organisation_ids}}},
            {"$unwind": "$children"},
            {
                "$group": {
                    "_id": {"organisation": "$organisation_id", "group": "$children.group_id"},
                    "n": {"$sum": 1},
                }
            },
        ]
    )
    counts = {}
    async for row in rows:
        counts.setdefault(row["_id"]["organisation"], {})[row["_id"]["group"]] = row["n"]
    return counts


@staff_router.get("", response_model=OrganisationList)
async def list_organisations(identity: Annotated[dict, Depends(require_staff)]):
    with database_errors():
        database = get_database()
        items = await database.kids_organisations.find({}).sort("name", 1).to_list(500)
        counts = await registered_counts(database, [item["_id"] for item in items])
    return {"items": [public_organisation(item, counts.get(item["_id"])) for item in items]}


@staff_router.post("", response_model=Organisation)
async def create_organisation(
    body: OrganisationInput,
    request: Request,
    identity: Annotated[dict, Depends(require_staff_write)],
):
    database = get_database()
    creation = body.model_dump(mode="json", exclude={"id"})

    async def write(session):
        await fence_staff_write(database, request, identity, session)
        existing = await database.kids_organisations.find_one(
            {"_id": str(body.id)}, session=session
        )
        if existing:
            if any(existing[key] != value for key, value in creation.items()):
                raise HTTPException(
                    409, "This creation ID was already used for another organisation."
                )
            return public_organisation(existing)
        current = timestamp()
        item = {
            "_id": str(body.id),
            **creation,
            "code": new_code(),
            "registration_open": False,
            "groups": [],
            "photo_day": None,
            "revision": 0,
            "created_at": current,
            "updated_at": current,
            "history": [{"action": "created", "actor_id": str(identity["_id"]), "at": current}],
        }
        await database.kids_organisations.insert_one(item, session=session)
        return public_organisation(item)

    with database_errors():
        return await transaction(database, write)


def replaced(groups, group):
    return [group if item["id"] == group["id"] else item for item in groups]


async def change(request, identity, organisation_id, action, plan):
    """Apply plan(current, session) -> $set fields to one organisation, recording who did it."""
    database = get_database()

    async def write(session):
        await fence_staff_write(database, request, identity, session)
        current = await database.kids_organisations.find_one(
            {"_id": str(organisation_id)}, session=session
        )
        if not current:
            raise HTTPException(404, "Organisation not found.")
        changes = await plan(database, current, session)
        if changes:
            at = timestamp()
            event = {"action": action, "actor_id": str(identity["_id"]), "at": at}
            current = await database.kids_organisations.find_one_and_update(
                {"_id": current["_id"], "revision": current["revision"]},
                {
                    "$set": changes | {"updated_at": at},
                    "$inc": {"revision": 1},
                    "$push": {"history": event},
                },
                return_document=ReturnDocument.AFTER,
                session=session,
            )
            if not current:
                raise HTTPException(409, CHANGED)
        return current

    with database_errors():
        item = await transaction(database, write)
        counts = await registered_counts(database, [item["_id"]])
    return public_organisation(item, counts.get(item["_id"]))


@staff_router.patch("/{organisation_id}", response_model=Organisation)
async def update_organisation(
    organisation_id: UUID,
    body: OrganisationUpdate,
    request: Request,
    identity: Annotated[dict, Depends(require_staff_write)],
):
    async def plan(database, current, session):
        if current["revision"] != body.expected_revision:
            raise HTTPException(409, CHANGED)
        if body.registration_open and not current["groups"]:
            raise HTTPException(409, "Add a class, group or team before opening registrations.")
        return {"registration_open": body.registration_open}

    action = "opened" if body.registration_open else "closed"
    return await change(request, identity, organisation_id, action, plan)


@staff_router.put("/{organisation_id}/photo-day", response_model=Organisation)
async def save_photo_day(
    organisation_id: UUID,
    body: PhotoDayUpdate,
    request: Request,
    identity: Annotated[dict, Depends(require_staff_write)],
):
    photo_day = body.model_dump(mode="json")["photo_day"]

    async def plan(database, current, session):
        if current["revision"] != body.expected_revision:
            raise HTTPException(409, CHANGED)
        return {"photo_day": photo_day}

    action = "photo_day_saved" if photo_day else "photo_day_removed"
    return await change(request, identity, organisation_id, action, plan)


@staff_router.put("/{organisation_id}/groups/{group_id}", response_model=Organisation)
async def save_group(
    organisation_id: UUID,
    group_id: UUID,
    body: GroupDetails,
    request: Request,
    identity: Annotated[dict, Depends(require_staff_write)],
):
    key = str(group_id)

    async def plan(database, current, session):
        groups = current["groups"]
        existing = next((item for item in groups if item["id"] == key), None)
        if existing:
            # The photo time is saved on its own, and details left out of the request stay.
            group = existing | body.model_dump(exclude_unset=True)
            return None if group == existing else {"groups": replaced(groups, group)}
        if len(groups) >= MAX_GROUPS:
            raise HTTPException(409, f"An organisation can have up to {MAX_GROUPS} groups.")
        return {"groups": [*groups, {"id": key, **body.model_dump(), "photo_slot": None}]}

    return await change(request, identity, organisation_id, "group_saved", plan)


@staff_router.put("/{organisation_id}/groups/{group_id}/photo-slot", response_model=Organisation)
async def save_photo_slot(
    organisation_id: UUID,
    group_id: UUID,
    body: PhotoSlotUpdate,
    request: Request,
    identity: Annotated[dict, Depends(require_staff_write)],
):
    previous, slot = body.model_dump()["previous"], body.model_dump()["slot"]

    async def plan(database, current, session):
        groups = current["groups"]
        group = next((item for item in groups if item["id"] == str(group_id)), None)
        if not group:
            raise HTTPException(404, "Class, group or team not found.")
        saved = group.get("photo_slot")
        if saved == slot:
            return None
        if saved != previous:
            raise HTTPException(409, "Someone else changed this photo time. Review it, then save.")
        if slot and not current.get("photo_day"):
            raise HTTPException(409, "Book the photo day before setting times.")
        return {"groups": replaced(groups, group | {"photo_slot": slot})}

    action = "photo_slot_saved" if slot else "photo_slot_removed"
    return await change(request, identity, organisation_id, action, plan)


@staff_router.delete("/{organisation_id}/groups/{group_id}", response_model=Organisation)
async def remove_group(
    organisation_id: UUID,
    group_id: UUID,
    request: Request,
    identity: Annotated[dict, Depends(require_staff_write)],
):
    async def plan(database, current, session):
        remaining = [item for item in current["groups"] if item["id"] != str(group_id)]
        if len(remaining) == len(current["groups"]):
            return None
        used = await database.kids_registrations.find_one(
            {"organisation_id": current["_id"], "children.group_id": str(group_id)},
            session=session,
        )
        if used:
            raise HTTPException(409, "Children are registered in this group, so it stays.")
        if current["registration_open"] and not remaining:
            raise HTTPException(409, "Close registrations before removing the last group.")
        return {"groups": remaining}

    return await change(request, identity, organisation_id, "group_removed", plan)


@staff_router.get("/{organisation_id}/registrations", response_model=RegistrationPage)
async def list_registrations(
    organisation_id: UUID,
    identity: Annotated[dict, Depends(require_staff)],
    after: UUID | None = None,
    group_id: UUID | None = None,
    page_size: Annotated[int, Query(alias="limit", ge=1, le=100)] = 25,
):
    """Newest first. `after` is the last registration of the page before.

    With `group_id`, only forms with a child in that group. Each form is returned whole.
    """
    query = {"organisation_id": str(organisation_id)}
    if group_id:
        query["children.group_id"] = str(group_id)
    with database_errors():
        database = get_database()
        if after:
            last = await database.kids_registrations.find_one({**query, "_id": str(after)})
            if not last:
                raise HTTPException(422, "Invalid page. Refresh the list.")
            query["$or"] = [
                {"created_at": {"$lt": last["created_at"]}},
                {"created_at": last["created_at"], "_id": {"$lt": last["_id"]}},
            ]
        items = (
            await database.kids_registrations.find(query)
            .sort([("created_at", -1), ("_id", -1)])
            .limit(page_size + 1)
            .to_list(page_size + 1)
        )
        families = {}
        linked = list({item["family_id"] for item in items if item["family_id"]})
        if linked:
            # Siblings may have been registered separately, on another page of this list.
            async for item in database.kids_registrations.find(
                {"organisation_id": str(organisation_id), "family_id": {"$in": linked}},
                {"family_id": 1, "children.uid": 1, "children.first": 1, "children.last": 1},
            ).sort([("created_at", 1), ("_id", 1)]):
                families.setdefault(item["family_id"], []).extend(item["children"])
    return {
        "items": [
            public_registration(item, families.get(item["family_id"], []))
            for item in items[:page_size]
        ],
        "next_cursor": items[page_size - 1]["_id"] if len(items) > page_size else None,
    }
