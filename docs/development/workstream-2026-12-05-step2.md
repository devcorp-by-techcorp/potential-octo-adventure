# Workstream: step 2, Tasks 3–11 (opened 5 December 2026)

> **Merged on 23 December 2026 as `589f0b4` (PR #14). This document is historical.** For the current
> state and next steps, read [`HANDOFF.md`](../../HANDOFF.md) and [the app work plan](app-work-plan.md).

This was the working document for the branch **`claude/step2-tasks-3-11`** and PR #14. The
build continued **step 2: enquiries, bookings and contacts on real data**, from Task 3.

Read these in order before any work:
1. this file;
2. `docs/superpowers/specs/2026-11-16-enquiries-bookings-contacts-design.md` (approved 18 November);
3. `docs/superpowers/plans/2026-11-18-enquiries-bookings-contacts.md` (the task-by-task build plan);
4. `docs/development/workplan-2026-12-04.md` (the status review and later workstreams);
5. `HANDOFF.md` (environment and working rules).

**Status, 23 December 2026:** Tasks 3–12 are built and merged. The results are in
`test_reports/2026-11-18-enquiries-bookings-contacts.md`. The final whole-branch review
ran and found five important problems; they are fixed on this branch, and an
independent re-review confirmed the fixes. The owner merged PR #14 on 23 December.

## Why a new branch

PR #13 was opened as the working PR for Tasks 3–11, but merged on 4 December with only the status
review in it. Its branch is closed for this work. Every reference to "PR #11" or to branch
`ccr-0e928c56-rva31i` in the build plan, the app plan or the 4 December workplan now means this
branch and its PR.

## Where `main` stood before the merge

As of 22 December. "This branch" is PR #14, which is now on `main`.

| Item | State |
| --- | --- |
| `main` | `56e7bad` (PR #13 merged). CI green on all four checks: backend (ruff + pytest), web (eslint + build + browser regressions), production web image and routing, R0 infrastructure tests. |
| Open PRs | This one (PR #14), and draft PR #15: the 22 December project assessment, release workplan and hardening. PR #15 is separate work; none of it is on this branch. |
| Step 1, foundation | Merged (PR #7, sign-out follow-up in PR #8). |
| Step 2 | Design and plan approved 18 November. **Tasks 1–2 merged** (PR #11): bookings paging; shared token response model and bearer fence tests. Tasks 3–12 are not on `main`; they are built on this branch. |
| Backend tests | On `main`: 437 passed, 2 skipped. On this branch: 462 passed, 2 skipped. Schema manifest current (28 collections) on both. |
| Mobile e2e | On `main`, 427 checks at the step-1 report: finance 22, api-client 42, session-state 18, auth 56, screens 125 clean, kids 88, studio 76. On this branch, 1,530 checks: harness 18, finance 22, api-client 64, session-state 18, query 228, auth 173, screens 125 clean, kids 88, studio 70, studio-data 724. |

## The work plan for this branch

**Tasks 3–12, the final whole-branch review, its fixes, their re-review and the merge are done.** The table is the plan as it was set on 5 December.

Each task follows the build plan exactly: a fresh builder for each task; tests written first and
seen failing; an independent review against the spec and the `_ds/apps/mobile` design before the
next task starts.

| # | Task | Depends on | Must prove (Review Focus in the plan) |
| --- | --- | --- | --- |
| 3 | **Data layer.** `@tanstack/react-query` **5.59.0** (exact pin); `src/query/{keys,invalidation,QueryProvider,retry}.ts`; keys rooted at the signed-in identity; one invalidation map; retry only on `unavailable`; 422 list messages in `client.ts`; test-only `/__test/studio-reset` and `/__test/studio-fixture` in `app_server.py`; `e2e/query.js`, `e2e/fixtures.js` | — | Two identities never share a cache key (unit test here, browser test in Task 10) |
| 4 | **Public enquiry sheet** on `POST /api/public/enquiries` (built on the backend's real route, `POST /api/bookings`); `dates.ts` (`melbourneToday`, `calendarLabel`); event types follow the backend list | 3 | Dates never shift for a Los Angeles viewer (`timezoneId: 'America/Los_Angeles'`) |
| 5 | **Inquiries list**: search, bulk triage, live new-enquiry count; new `studio-data.js` suite | 3 | Changing the status filter on page 2 resets the cursor; the backend's 422 never shows |
| 6 | **Inquiry detail**: triage save, `ReconcilePanel` for conflicts, create or open the planning booking | 5 | Double-submit sends one request; a 409 keeps the draft; a network drop never claims "Saved" |
| 7 | **Bookings list and detail** on the Task 1 paging | 4, 6 | Planning → confirmed is a live request that shows the backend's 409 message |
| 8 | **Shoot Tracker** phases derived from booking state | 7 | Trimmed phases recorded |
| 9 | **Contacts** as read-only client identities; grant revoke | 3 | Partners tab and the "confirmed date" e2e section removed and recorded as trims |
| 10 | **Dashboard**; the in-session 401 browser test; cache isolation across sign-outs | 5, 7, 8 | Nothing of staff A visible to staff B or a client, not even for one frame |
| 11 | **Verification**, test report `test_reports/2026-11-18-enquiries-bookings-contacts.md`, docs | all | Every suite counted; no step-2 screen reads seeded data |
| 12 | **Step-1 leftovers** (below), on this branch by owner decision, 5 December | 11 | Each item tested; the full verification re-run and the test report updated |

After Task 12:
- post the consolidated trimmed list on the PR;
- run the final whole-branch review on the most capable model available, and one fix wave,
  then a scoped re-review (all done);
- the owner reviews and merges PR #14 (merged 23 December).

**Done means:** the step-1 leftovers in Task 12 are closed, and all six step-2 surfaces (public enquiry sheet, Inquiries, Bookings, Shoot
Tracker, Contacts, Dashboard) run on real backend data on desktop web and at phone width; every
trim is recorded; backend, mobile e2e and web suites are green locally and in CI.

### Task 12: the step-1 leftovers (owner decision, 5 December)

The owner decided these go on this branch, after Task 11 and before the final whole-branch
review. They are Workstream B in the 4 December workplan. Task 12 gets the same builder and
independent review as the others, then re-runs the Task 11 verification and updates the test
report:
1. client wording in the phone "More" menu, and an account menu in the compact-web client view;
2. test harness: resolve a bare `APP_TEST_PYTHON` through `PATH`; SIGTERM before SIGKILL in
   `run.js`; a request error handler in `serve.js`; condition waits instead of fixed
   `waitForTimeout` where suites touch step-2 screens;
3. `WWW-Authenticate: Bearer` on bearer 401s (check that the web portal ignores it);
4. let the dev seed repair a half-finished run.

All four were built on 23 December. The results are in the test report, under "Task 12".

### Rulings made during the build

- **Task 3: the fixture client's id is a UUID.** The plan says grants go to the fixture client
  `app-client`. Contact and grant routes accept only UUID client ids, so the fixture client is
  `0a9c11e7-0000-4000-8000-000000000001` (same email `client@example.test`, name and password).
  Read "app-client" in the plan (Tasks 3 and 9) as that id.
- **Task 3: grant fixtures write what a real accept writes.** Each grant also writes an accepted
  `client_invitations` record and a `client_invitation_heads` entry, and bumps the client's
  `access_revision`; `/__test/studio-reset` also clears `client_invitation_heads`. A granted
  enquiry's email must normalise to the fixture client's email (otherwise 422).
- **Legacy enquiry statuses (owner decision, 10 December):** `GET /api/studio/enquiries` (no
  status filter) and enquiry detail returned 500 when a stored `studio_status` was outside new /
  in review / archived, which Task 5's "All" filter and its `legacy_waiting` seed hit. The owner
  approved a **read-only backend fix**: the list and detail responses carry any stored status
  text; writes (triage, bulk triage) still accept only new / in_review / archived, and the list's
  `status` filter is unchanged. This is the one approved exception to "backend business behaviour
  does not change". The app shows an unknown status as its raw value.

### Review notes carried to the final review

- Task 1:
  - more cursor-mismatch cases;
  - `from` and state filters combined with paging;
  - a forced `updated_at` tie between two bookings;
  - index creation on every request (follows the existing pattern).
- Task 2:
  - the revoked-token test is refused by `require_staff` before the in-transaction fence runs;
  - `PublicIdentity.name: str` would turn a nameless identity into a 500;
  - new test constants sit mid-module in `test_bearer_sessions.py`.

## Known gaps and incomplete features

### Every app screen, by data source today

Updated 22 December for this branch, and true of `main` since the merge on 23 December: sign-in,
sessions, route guards and the six step-2 screens use the backend.

| Screen | Today | Real data arrives in |
| --- | --- | --- |
| Public enquiry sheet (`EnquirySheet`, from `marketing.tsx`) | **Backend** | Done (Task 4) |
| Studio: Inquiries | **Backend** | Done (Tasks 5–6) |
| Studio: Bookings | **Backend** | Done (Task 7) |
| Studio: Shoot Tracker | **Backend** | Done (Task 8) |
| Studio: Contacts | **Backend** (invited clients only) | Done (Task 9) |
| Studio: Dashboard | **Backend** | Done (Task 10) |
| Illuminate Kids panels on Dashboard, Bookings, Inquiries and Shoot Tracker | Seeded, labelled "Sample data until Illuminate Kids is connected." | Step 4 |
| Studio: Content | Seeded, except the new-enquiry count, which is real | Step 3 |
| Studio: Documents | Seeded | Step 3 |
| Client: Home (phase tracker), Documents, Profile, Intake | Seeded | Step 3 (`GET /api/client/bookings`) |
| Studio: Finance (GST, BAS, PAYG, ledger, suppliers) | Seeded, engine runs locally | Step 4 (no backend service exists) |
| Studio: Staff | Seeded | Step 4 |
| Studio: Illuminate Kids, public `/kids/*` registration | Seeded | Step 4 (no backend service exists) |
| Client: Inbox | Seeded | Step 4 (inbox and e-signature) |
| Client: Gallery, Prints | Seeded | Step 5 (needs the media Worker deployed) |
| Marketing page content | Static | Not planned to change |
| Luma in the app | Offline fallback unless `EXPO_PUBLIC_LUMA_ENDPOINT` is set | Not scheduled |

### Features this step deliberately trims

The spec's "Deferred, recorded as trimmed" table is the starting list; builders add to it. In
short:
- the six-state enquiry machine and its audit trail (the backend has triage status only);
- "Confirm booking" (planning → confirmed is refused by owner decision until the evidence checks);
- client invitations, including "Add to contacts" (the accept link needs a configured page address
  that works from native);
- booking money, package, time and brief fields; booking resources;
- tracker phases "Agreement Sent", "Deposit Pending" and "Archived";
- the Contacts partners tab and contact creation;
- dashboard revenue, value and activity feed;
- striking through booked dates in the public sheet (no public availability endpoint).

### Backend and platform gaps outside this step

- No enquiry workflow states or audit trail beyond triage.
- No evidence checks (scheduling, authority, agreement, payment), so no booking can be confirmed.
- No public availability endpoint; no booking resources in use.
- No partners/suppliers collection; no finance, inbox, e-signature, Illuminate Kids or staff
  management services.
- The web portal's `DELETE /api/studio/client-access/{id}` call was broken: the backend has no such
  route, so that button did not remove access. PR #15 removes the button. "Client enquiry access",
  on the same page, does revoke access.
- Native has no reconnect handling (no NetInfo). Recorded in `app-work-plan.md`.
- The Expo web build is not deployed anywhere; only proven locally and in CI.

### Outside the repo, owner-gated

- **Gallery media Worker:** configured for `media.illuminatemygallery.com.au`, not deployed. Needs
  the owner's `CLOUDFLARE_WORKER_SHARED_SECRET` and a scoped `CLOUDFLARE_API_TOKEN` on the cloud
  environment. Required before step 5.
- **Native verification:** never run. The checklist in `test_reports/2026-11-15-app-foundation.md`
  plus the step-2 items in `docs/app-local-development.md` need a real device or simulator.

## Requirements for the session

### Environment

- Run in the **`potential-octo-adventure`** cloud environment, not Default and not
  `civicmaps-rebuild`. Its setup script installs the pnpm workspace, `backend/.venv`, Chromium for
  Playwright 1.58, Wrangler and `cf`, and pre-pulls `mongo:7.0.16`.
- `cdn.playwright.dev` must be allowed: both browser suites use Playwright 1.58, which cannot use
  the container's pre-installed Chromium.
- Start Docker and the replica set at the beginning of the session and after any worker restart:

  ```bash
  (dockerd >/tmp/dockerd.log 2>&1 &); until docker info >/dev/null 2>&1; do sleep 1; done
  bash backend/tests/start_mongodb.sh
  ```

  If Docker Hub returns 429:
  `MONGO_IMAGE=mirror.gcr.io/library/mongo:7.0.16@sha256:c630c59342c1493d50345136df2af14a76b9e827dd5316bfabee07a0880a5f3a bash backend/tests/start_mongodb.sh`.
- Test settings (set on the environment, or export them):
  `TEST_MONGODB_URI` and `BROWSER_MONGODB_URI` = `mongodb://127.0.0.1:27017/?replicaSet=phase3`;
  `APP_TEST_PYTHON=backend/.venv/bin/python`.

### Checks before each task is called done

```bash
cd backend && .venv/bin/ruff check . && .venv/bin/pytest -q && .venv/bin/python export_database_schemas.py --check
pnpm lint:web && pnpm typecheck:mobile
pnpm e2e:mobile             # every suite; screens reports "N clean, M with findings"
node scripts/check-design.mjs
```

### Process the owner expects

- One task at a time, in order, each with its own independent review before the next starts.
- After each reviewed task, the controller:
  1. pushes the branch;
  2. posts one PR comment listing the task's trims and replaced checks (surface, trimmed, why,
     restores in, files);
  3. writes one Empirical record per trim;
  4. ticks the task in the PR description.
- Empirical: write to the **IlluminateStudios** workspace (check the selected workspace first),
  tagged `potential-octo-adventure`, `studio-suite`, `trimmed-surface` and the surface name.
- The plan names the `superpowers:subagent-driven-development` skill. If it isn't available in
  the session, follow the same loop by hand: builder, then reviewer, then controller duties.

### Rules that hold throughout

- The backend is the source of truth: no seeded data or faked behaviour on a step-2 surface.
- Backend business behaviour does not change in this step (only the Task 1 paging, already merged).
- Build new controls from `src/components/ui.tsx` primitives and `useTokens()` colours; no
  hard-coded hex or font families; 44×44 minimum touch targets at phone width; set `aria-checked`
  directly on checkboxes.
- Never commit secrets; the repo is public.
- Never approve or merge the PR; the owner does that. Use `gh api` REST (GraphQL porcelain such as `gh pr` fails).
- `ruff check` enforces 100-character lines; don't run `ruff format` across the repo.

## Owner decisions open

1. Whether to remove now-public items: the Railway preview hostname, staff-style
   `@illuminatestudios.com.au` addresses, seeded demo emails, test reports.
2. Whether to add the Claude Design handoff bundle and chat transcripts to the repo.
3. Whether to keep Prints in the client portal's phone "More" menu.
4. The wage cash-flow patch, to be applied in the Claude Design project (`_ds/` is hash-verified).
5. Where the evidence-checks step sits relative to steps 3 and 4.

Decided 5 December: the step-1 leftovers go on this branch as Task 12, after Task 11.
