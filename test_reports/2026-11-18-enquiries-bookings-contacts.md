# Enquiries, bookings and contacts verification: step 2

The file name carries the plan's date. The checks below were run on **23 December 2026 (UTC)**.

Scope: six surfaces of the Expo app now read and write the real backend: the public enquiry sheet,
Inquiries, Bookings, the Shoot Tracker, Contacts and the Dashboard. This covers Tasks 1–11 of
`docs/superpowers/plans/2026-11-18-enquiries-bookings-contacts.md`, and Task 12, the leftovers from
step 1.

Branch: `claude/step2-tasks-3-11` (PR #14). Tasks 1 and 2 merged earlier in PR #11. Nothing on this
branch has been merged or deployed.

**Still open in step 2:** the final whole-branch review.

## Native verification: NOT RUN

Nothing here was run on iOS or Android. The cloud container has no simulator, no emulator and no
attached device (`xcrun`, `emulator` and `adb` are absent). Do not read any result below as a
statement about the phone app: "phone" in a check name means a phone-sized browser window.

A person with a device or simulator should follow
[docs/app-local-development.md](../docs/app-local-development.md), run the five steps in
[the step-1 report](2026-11-15-app-foundation.md), then these step-2 steps. Section 5 of the local
development guide has the full wording.

1. **An enquiry from the phone.** Send one from the marketing page. The receipt shows an `IS-…`
   reference, and the calendar starts from today's date in Melbourne.
2. **Triage.** As staff, open that enquiry, change its status and note, and save. The received
   time is in Melbourne time.
3. **A booking state move.** Create the planning booking. "Confirm booking" is refused with the
   backend's message. Cancel the booking, then reopen it to planning.
4. **The cache is cleared after sign-out.** Sign out and sign in as the client. No studio data
   appears at any point.
5. **No reconnect refresh.** This is a known limit: after the network returns, lists refresh only
   when the app comes back to the foreground.

Steps 1 and 2 also check that the phone's JavaScript engine supports the Melbourne time zone
(`melbourneToday` and `melbourneDateTime` in `apps/mobile/src/data/dates.ts`).

## Verification commands and results

All run at commit `049f83c`, the last code change of Task 12; only documents changed after it. The
database was MongoDB 7.0.16, a single-node replica set named `phase3`.

| Check | Result |
| --- | --- |
| `ruff check .` (backend) | All checks passed |
| `pytest` (backend, full) | 462 passed, 2 skipped, 1 warning. Both skips are in `test_deploy_server.py`: "IPv6 unavailable" in this container |
| `export_database_schemas.py --check` | 28 collection schemas and index/source manifest are current |
| `pnpm lint:web` | Passed, no findings |
| `pnpm typecheck:mobile` | Passed, no errors |
| The full mobile e2e command (`npm run e2e` in `apps/mobile`, which is what `pnpm e2e:mobile` runs) | Exit 0. 1,396 checks, none failing (table below) |
| `node scripts/check-design.mjs` | Token mirrors match; 25 runtime variables resolve |

Notes on how they were run:
- The backend tools ran from this branch's `backend/` folder with the Python environment of another
  checkout. The backend modules loaded were confirmed to be this branch's.
- The design check needs a built copy of `packages/tokens`, and its build tool was not installed
  here. A copy built elsewhere from identical source was used, then removed.
- The one warning is a Starlette multipart deprecation notice. The step-1 report has it too.

| Suite | Result |
| --- | --- |
| `harness.js` (new) | 18 passed, 0 failed |
| `finance.js` | 22 passed, 0 failed |
| `api-client.js` | 46 passed, 0 failed |
| `session-state.js` | 18 passed, 0 failed |
| `query.js` (new) | 209 passed, 0 failed |
| `auth.js` | 139 passed, 0 failed |
| `screens.js` | 125 clean, 0 with findings |
| `kids.js` | 88 passed, 0 failed |
| `studio.js` | 70 passed, 0 failed |
| `studio-data.js` (new) | 661 passed, 0 failed |
| Total | 1,396 checks (1,271 passed plus 125 clean screens), 0 failing |

**Not run here:** the web portal's browser suites (`web/tests/`), the production web image and the
infrastructure tests. This branch changes no file in `web/`, `infra/` or the CI workflows,
and CI runs these checks on each push.

## No step-2 screen reads seeded data

The plan's search for `useRecords`, `~/data/seed` and `~/data/enquiry` in the five admin screens,
`EnquirySheet.tsx` and `BookingDetail.tsx` finds **nothing**, not even a helper.

Two things to know:
- The **Illuminate Kids panels** on the Dashboard, Bookings, Inquiries and the Shoot Tracker are
  still sample data, by design. Each one says "Sample data until Illuminate Kids is connected."
- **Finance** and **Documents** still use the seeded bookings and contacts. They belong to steps 4
  and 3.

Task 11 removed what nothing reads any more: `inquiries` and `newInquiryCount` from
`src/state/records.tsx`; and, from `src/data/seed.ts`, the sample enquiries (`INQUIRIES_FULL`, with
their `Inquiry` type, and the shorter `INQUIRIES`) and the old sample dashboard figures (`KPIS`).

## Review Focus coverage

The plan named five situations that are easy to miss. All checks named here passed. Unless noted,
each browser check ran at phone and desktop size. `query.js` checks run once, without a browser.

1. **Changing the status filter while on page 2 of the inbox** (`studio-data.js`):
   - "on page 2, switching the filter to "New" shows page 1 of new enquiries"
   - "switching the filter sends no cursor"
   - "switching the filter shows no error alert"
2. **Double-clicking Save, "Create planning booking" or a state move** (`studio-data.js`):
   - "a double click on "Save changes" sends exactly one PATCH"
   - "a double click on "Create planning booking" sends one request and creates one booking"
   - "two "Save booking details" clicks in the same tick send one PATCH"
   - "a double-clicked stage move (two clicks in the same tick) sends one PATCH"
   - "a double-clicked tracker move (two clicks in the same tick) sends one PATCH"
   - A repeated create returning the same booking is covered in the backend:
     `test_bookings.py::test_create_is_idempotent_and_lifecycle_is_revisioned`.
3. **One person signs out and another signs in on the same browser.**
   - `query.js`: "no invalidation under one root ever matches a key under another root";
     "isolated keepPreviousData shows nothing of staff A under staff B"; "an identity change drops
     the previous identity's queries"; "signing out drops every identity's queries"
   - `auth.js`: "isolation: after a sign-out the client never sees the enquiry, in any frame";
     "isolation: after a portal switch the client never sees the enquiry, in any frame";
     "isolation: after a sign-out, a new staff sign-in shows no cached enquiry while the list is
     held", and the same after a portal switch
   - Limit: the browser checks sign the same staff account back in. Two different staff accounts
     are covered only by the `query.js` checks.
4. **The network drops in the middle of a save** (`studio-data.js`):
   - "while a dropped save is pending, "Changes saved." never shows"
   - "a dropped save shows the retryable unavailable message as an alert"
   - "a dropped save keeps the draft"
   - "a dropped save never claims "Changes saved.""
   - "retrying once the studio answers saves the draft"
   - "a dropped booking save keeps the draft and never claims "saved""
5. **A viewer in Los Angeles.**
   - `studio.js`, phone size only: "a Los Angeles viewer sends 14 June 2027 and preferred_date is
     stored as "2027-06-14"" (the date moves with the year the test runs)
   - `studio-data.js`: "in Los Angeles the list shows a booking stored as 2027-06-14 as
     "14 Jun 2027"", and the matching checks for the booking detail, the tracker and the dashboard
   - `query.js`: "a Los Angeles process gets the same dates"

The session-expiry check carried over from step 1 is also done, in `auth.js`: "a session that
expires on /inquiries lands on /sign-in, without a reload", then "and says "Your session has
expired. Please sign in again."".

## A fix between Tasks 9 and 10

Commit `5745613` stops Inquiries losing unsaved triage notes when the open enquiry changes. The app
now stays on the enquiry and says "Save, discard or reconcile your changes first." A search or a
refreshed list no longer replaces it either. The checks are in the "Inquiry unsaved draft" section
of `studio-data.js`, for example "clicking another enquiry keeps the unsaved note" and ""Discard
changes" restores the saved note and status".

## Task 12: the leftovers from step 1

1. **The client's menu speaks to the client.** On a small screen, the client's "More" sheet now
   shows their own name and initials, "Client portal", "Your profile", "Switch to studio portal"
   and Sign out. It used to show the studio manager. The avatar in the header shows the client's
   initials instead of a sample couple's. Every control in the sheet and in the icon-only side rail
   has a name for screen readers. The staff sheet is unchanged: before and after screenshots at
   390×844 are identical. 35 new checks in `auth.js` cover the client at 390, 700 and 820 pixels
   wide, and staff at 390.
2. **The test harness stops cleanly.**
   - `run.js` finds a bare `APP_TEST_PYTHON`, such as `python3.12`, through `PATH`.
   - It asks the running suite and the backend to stop, and kills either one after 5 seconds.
   - `serve.js` survives aborted requests and a lost backend. `harness.js` tests all of this.
   - By hand, with the real backend and a browser suite running, Ctrl+C (SIGINT) ended with exit
     code 130 and SIGTERM with 143. Neither left a process behind.
   - The browser suites now wait for the page to finish (`waits.js`) instead of for a fixed time.
     The fixed waits that remain each prove that something does not happen, and say so.
3. **A refused bearer token gets `WWW-Authenticate: Bearer`** with its 401. Cookie sessions and
   failed sign-ins don't. Nine new cases in `test_bearer_sessions.py`. The web portal ignores the
   header: with and without it, its studio and client pages showed the same screen and no browser
   prompt.
4. **The dev seed finishes a half-finished run.** It creates only what is missing and says what it
   created and what was already there. A second run after a complete one changes nothing. 14 new
   tests in `test_seed_dev_accounts.py`, plus one run by hand.

Task 12 trimmed nothing and replaced no check: no existing check was removed or reworded.

## Replaced checks

These existed on `main` and changed because the screens moved to real data. The list comes from
comparing the check names on `main` (`56e7bad`) with this branch, and agrees with the task comments
on PR #14. `kids.js`, `screens.js`, `finance.js` and `session-state.js` are unchanged.

**`studio.js`: rewritten against the backend**

| Check on `main` | Now |
| --- | --- |
| enquiry sheet opens on the date step, no prices | the sheet opens on the date step, with no prices |
| cannot continue without a date | Continue needs a date |
| submission gives a reference and promises nothing | after sending, the reference matches IS-… and nothing is promised |
| enquiry carries its reference, venue and source | a backend enquiry opens with its reference, email and preferred date; staff detail holds the phone, venue, message and consent as sent. The seeded "source" line is a recorded trim |
| only allowed transitions are offered | no six-state transitions, confirm or "Add to Contacts" are offered |
| enquiry state survives navigation | the saved triage status survives navigation |
| dashboard counts the new tentative request (3) and 6 contacts | dashboard counts the backend's enquiries (2 active, 1 new) and 1 client with access |
| Finance "Add partner" opens the directory with the partner form | Finance "Add supplier" / "Add partner" opens the Suppliers form |

"details need a name", "details need a valid email" and "directory no overflow" keep their names and
run against the new screens.

**`studio.js`: removed, because the feature is a recorded trim**

- *Public sheet:* a date with a confirmed booking is refused; the date just confirmed is now refused
  on the public calendar.
- *Six-state enquiries and confirmation:* confirm is blocked without a linked client; confirm creates
  the booking and records the audit trail; a confirmed enquiry offers no further transitions; booking
  is on the schedule, surname-first, confirmed; dashboard: 2 awaiting review, 7 contacts, 6 active
  bookings; the confirmed booking raises its 30% retainer in Finance; booking is on the shoot tracker;
  closing a request creates no booking.
- *Contacts directory:* directory opens on the Contacts tab with both groups; fuzzy search finds an
  enquiry-only client by a misspelt name; search matches a phone number ignoring spaces; search matches
  a partner by ABN digits; add contact needs a name; add contact refuses a duplicate email; contact
  added; Clients tab filters by stage (Potential); Clients tab includes past clients from settled
  invoices; letter index is by surname; client autocomplete shows which field matched; partner
  autocomplete matches on ABN; Partners tab has a type-of-business filter; partner ABN length is
  validated; new partner is indexed, filtered by type, shown as Potential; a partner row opens its
  record in Finance → Suppliers.

**`auth.js`: same names, now looking for real dashboard text**

- staff session survives a reload
- while the logout is pending no studio data is shown
- restore renders no studio data before the session resolves
- restore completes into the dashboard
- an unreachable backend shows the unavailable panel
- Try again restores the session

Some checks written during step 2 were also reworded before it finished. Those are in the PR #14
task comments.

## Backend changes in this step

- **Task 1:** cursor paging and planned-date order for `GET /api/studio/bookings` (merged, PR #11).
- **Task 2:** one shared response model for the two token routes, with no change to the replies
  (merged, PR #11).
- **Approved by the owner on 10 December:** enquiry reads now show any older stored status instead
  of failing. Saving still accepts only new, in review or archived. Covered by
  `test_studio_enquiries.py::test_legacy_status_reads_raw_writes_and_filters_stay_strict` and
  `::test_null_status_reads_as_new`.

## What was trimmed

Every trim is in the "Deferred, recorded as trimmed" table of
`docs/superpowers/specs/2026-11-16-enquiries-bookings-contacts-design.md` or in the task comments on
PR #14. Task 12 added none. The consolidated list is to be posted on the PR.

## Known limits

- **Unsaved work:** switching tabs or reloading the page drops unsaved triage notes and booking
  edits without a warning. Moving between enquiries keeps them.
- **Dashboard at midnight:** a dashboard left open and idle past midnight in Melbourne shows
  yesterday's view until it refreshes.
- **"Observed at"** on the Dashboard is the time of one request, the reporting one. The other
  figures can be slightly older or newer.
- **Native reconnect:** the phone app does not notice the network coming back (no NetInfo). It
  refreshes when it returns to the foreground.
- **No request timeout:** the app waits for as long as a request hangs. On a phone, the booking
  sheet's Close button stays blocked until that request ends.
- **Sample names that remain:** the client's Home and profile pages still show a sample couple, and
  the staff "More" sheet shows the sample studio manager. Those pages belong to later steps.
- **Web portal revoke button:** see the open items in `docs/development/app-work-plan.md`.

## Not covered

- All native behaviour (see above).
- Browsers other than Chromium.
- "More clients" paging in Contacts: the test data has only one client.
