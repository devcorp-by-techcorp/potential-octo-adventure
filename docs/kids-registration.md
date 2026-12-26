# Illuminate Kids registration

Parents register their children and choose consent in the app at `/app/kids/register`; the Kids page
on the website links to it. Staff manage it in the app under Illuminate Kids → Organisations.

1. Staff add a school, centre or club and its classes, groups or teams. It gets a linking code
   (`ILK-` and six characters) and starts **closed**.
2. Staff open registrations and pass on the code. While an organisation is closed, its code gets the
   same answer as one that does not exist.
3. A parent enters the code, their details and each child, and turns on the consent they want. Every
   option starts off, and a child with none is excluded from all photos.
4. Each child gets a permanent number (`IK-123456`). Staff see who registered and what they chose.

## Rules the backend enforces

`backend/kids_registration.py`, collections `kids_organisations` and `kids_registrations`:

- Consent is false unless the request says true. Sibling consent also needs linked siblings.
- The stored `consent_version` ties a choice to the wording shown. Raise `CONSENT_VERSION` when the
  wording in `apps/mobile/src/data/kids.ts` (`TIERS`) changes.
- A resent form saves once, even if registrations have closed since. A changed resend is refused.
- Code lookups are limited to 10 a minute per visitor and registrations to 6.
- Children's numbers are identifiers for people, not secrets. They must never grant access.
- Submitted details are never repeated in an error.
- A class with registered children cannot be removed, even while a registration is being saved: each one
  updates the organisation's `registration_checks`, which conflicts with staff changes.

## Not built yet

- Parents cannot sign in later to see or change a registration, and staff cannot correct or delete one.
- No email is sent.
- Organisations cannot sign in or upload class lists, so names are not matched to other groups. The
  organisation portal (`/app/kids/org`) and the other staff Kids tabs show sample data.

## Before opening registrations for real families

Publish a privacy policy covering children's details, and decide how long registrations are kept and
how a family has theirs deleted. Until then use made-up details only.

## Deploying

Create the two collections before the backend that needs them is deployed, or its pre-deploy check
stops the release: see [database initialization](database-initialization.md).
