# Illuminate Kids registration

Parents register their children and choose consent in the app at `/app/kids/register`; the Kids page
on the website links to it. Staff manage it in the app under Illuminate Kids → Organisations.

1. Staff add a school, centre or club and its classes, groups or teams. It gets a linking code
   (`ILK-` and six characters) and starts **closed**.
2. Staff open registrations and pass on the code. While an organisation is closed, its code gets the
   same answer as one that does not exist.
3. A parent enters the code, their details and each child, and turns on the consent they want. Every
   option starts off, and a child with none is excluded from all photos.
4. Each child gets a permanent number (`IK-123456`). Staff open a class, group or team to see who has
   registered in it. They see each family's form with every detail
   named: the child, their school, class, teacher and linked siblings, a yes or no for each consent
   option, then the parent or guardian who registered them.

Each organisation can have one photo day: a name, date, status (Pencilled or Confirmed), stage and
the number of children expected. It is stored on the organisation (`photo_day`). The Kids Dashboard,
Bookings and Shoot Tracker, and the Kids panels on the main studio screens, list these organisations;
Inquiries lists the enquiries sent from the Kids forms, which staff answer in the main inbox.

Each group can have a number of children expected (`expected`) and a photo time (`photo_slot`: a start
time and a length in minutes) on its organisation's photo day. The organisation shows its groups with
registered out of expected, and a running order that points out overlapping times. Parents never see
either. Changing the photo day's date keeps the times; removing the photo day hides them until another
is booked.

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
- A photo time is refused if someone else changed it after it was last read, or without a photo day.

## Not built yet

- Parents cannot sign in later to see or change a registration, and staff cannot correct or delete one.
- No email is sent.
- Organisations cannot sign in or upload class lists, so names are not matched to other groups. The
  organisation portal (`/app/kids/org`) and Kids finance show sample data.
- An organisation cannot have more than one photo day, and past ones are not kept.

## Before opening registrations for real families

Publish a privacy policy covering children's details, and decide how long registrations are kept and
how a family has theirs deleted. Until then use made-up details only.

## Deploying

Create the two collections before the backend that needs them is deployed, or its pre-deploy check
stops the release: see [database initialization](database-initialization.md).
