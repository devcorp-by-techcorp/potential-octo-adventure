# Code review findings, 22 December 2026

## Summary

Whole-repository review of `main` (`56e7bad`) and PR #14 (`40b5f59`). The transaction handling,
session model and test depth are strong. The problems are mostly at the edges: what happens behind
the production proxy, dependency age, and a few unguarded paths.

**Coverage.** Read closely: the backend modules, the mobile session, API and query code, the
PR #14 screens, the media Worker, and the CI and deployment files. Sampled: `web/src` and the backend
tests. Not reviewed: the seeded screens that steps 3–5 replace, and `_ds/`.

**Evidence.** *Reproduced* means a scratch test or script showed the fault. *Measured* means a tool
or installed file showed it. *Read* means it follows from the code but was not run. Line numbers
are from PR #14; its backend differs from `main` only in `studio_enquiries.py` and test files.

## Critical issues

These block a release.

| # | File | Line | Issue | Severity | Evidence |
| --- | --- | --- | --- | --- | --- |
| R1 | `backend/auth.py`, `client_auth.py`, `client_recovery.py`, `client_access.py`, `entry.py` | 179, 73, 124, 345, 82 | **All users behind the proxy share one rate limit.** Limits use the connecting address, which in production is the proxy. The whole site gets 20 staff sign-ins per 15 minutes, 20 client sign-ins, 10 recovery requests, 6 enquiries a minute and 15 chat messages a minute. One visitor can use them up for everyone. `docs/deployment.md` and `docs/entry-page.md` mention this, but it is unresolved. The documented fix of listing trusted *networks* can't work on Uvicorn 0.25, which matches exact addresses only. | 🔴 Critical | Reproduced: enquiries from 8 forwarded addresses gave 6 × 201, then 429 |
| R2 | `backend/requirements.txt` | 3–15 | **Vulnerable backend packages.** 28 advisory entries across `starlette` 0.37.2 (through FastAPI 0.110.1), `pymongo` 4.5.0 and `cryptography` 46.0.7. | 🔴 Critical | Measured with pip-audit; see [upgrade trial](#upgrade-trial) |
| R3 | `apps/mobile/package.json` | 23 | **Expo SDK 51 can't be submitted to either store.** It targets Android API 34; [Google Play requires 36](https://developer.android.com/google/play/requirements/target-sdk) since 31 August 2026. [Apple requires Xcode 26](https://developer.apple.com/news/upcoming-requirements/) since 28 April 2026; [Expo's version table](https://docs.expo.dev/versions/latest/) lists SDK 56–58 with API 36 and Xcode 26.4+. | 🔴 Critical for native | Measured in the installed SDK. An SDK 51 build on Xcode 26 was not tried. |
| R4 | `backend/client_access.py` | 255 | **Issuing a client invitation from the native app fails after saving.** The link is built from the `Origin` header, which native requests don't send. The server returns 500, but the invitation already exists and any earlier pending one is revoked. No app screen calls this yet. | 🟠 High | Reproduced: 500 with one pending invitation saved |
| R5 | `web/src/pages/StudioInvitations.jsx` | 60 | **"Revoke this accepted access" never revokes.** It calls a `DELETE` route the backend doesn't have. Staff see "Not Found" and the client keeps access. The separate "Client enquiry access" panel on the same page does work. Known since November, still live. | 🟠 High | Reproduced at the API: 404 |
| R6 | `apps/mobile/app/(admin)/inquiries.tsx` | 135, 201 | **Unsaved triage notes are lost without warning.** On wide screens this happens when staff open another enquiry, search, or simply when a new enquiry arrives and the list refreshes. Bookings already guards against this. PR #14 only. | 🟠 High | Reproduced in a browser, all three ways |

## Suggestions

| # | File | Line | Suggestion | Category |
| --- | --- | --- | --- | --- |
| R7 | `backend/auth.py`, `client_auth.py` | 180, 80 | Anyone who knows an email can lock its owner out: five attempts per 15 minutes count before the password check, and successful sign-ins count too. *Reproduced.* | Security, medium |
| R8 | `backend/db.py`, `server.py` | 127, 113 | `/api/health/db` is public and returns the database name, pool settings and, when the database is down, raw driver errors with internal host names. *Reproduced.* | Security, medium |
| R9 | `web/package.json`, `pnpm-lock.yaml` | – | `pnpm audit` reports 4 critical, 76 high, 40 moderate and 12 low. Most come through Expo's build tools. Two need direct action: `react-router` below 7.18.5 ships to browsers (several of its advisories concern server features this app doesn't use), and `vite` below 6.4.6 is a build tool. *Measured.* | Security, medium |
| R10 | `backend/requirements.txt`, CI, Dockerfile | – | Builds aren't repeatable: some Python packages use open ranges, nothing is hashed, and GitHub Actions and base images are pinned by movable tags. CI has no dependency audit. *Read.* | Supply chain, medium |
| R11 | `backend/tests/test_bookings.py` | 369 | An intermittent test: it sorts timestamps as text, and one saved on an exact second is written without a fraction, so it sorts wrongly. The API order is right. *Reproduced on `main`; PR #14 has the same test.* | Tests, medium |
| R12 | `backend/notifications.py`, `client_recovery.py` | 100, 380 | Failed notification and recovery emails are retried only when someone runs a script. Nothing schedules it. Documented for recovery. *Read.* | Reliability, medium |
| R13 | `web/Caddyfile` | 6 | No Content-Security-Policy, HSTS or frame protection, so the staff portal can be framed by another site. *Read.* | Security, medium |
| R14 | `web/Caddyfile` | 17 | No request size limit at the proxy, and JSON routes have none either. Document uploads are bounded. *Read.* | Security, medium |
| R15 | `infra/media-worker` | – | The Worker checks gallery tokens, but no backend code issues them; only a test script does. Step 5 needs this. *Read.* | Missing feature |
| R16 | `backend/studio_enquiries.py`, `client_access.py` | 207, 201, 288 | Three staff writes skip the in-transaction session check used elsewhere, leaving a small window after an account is disabled. *Read.* | Security, low |
| R17 | several backend modules | – | At least four near-copies of that session check exist. One shared helper would keep them aligned. *Read.* | Maintainability |
| R18 | `backend/client_access.py` | 623 | A client's bookings come from their first 100 grants in no set order, so a client with more could miss recent ones. *Read.* | Correctness, low |
| R19 | several backend modules | – | Indexes are re-created on every request. Move this to the existing database initialisation step. *Read.* | Performance, low |
| R20 | `apps/mobile/src/api/client.ts` | 112 | A successful response that isn't JSON raises a raw `SyntaxError` rather than the app's own error type. *Read.* | Error handling, low |
| R21 | `backend/requirements.txt` | 5 | Motor is [deprecated](https://www.mongodb.com/docs/drivers/motor/): only critical fixes since May 2026, and support ends on 14 May 2027. Plan a move to PyMongo's async API. | Maintainability |
| R22 | `apps/mobile/app.json` | – | No icon, splash screen or `eas.json`, so no store build can be made. *Read.* | Release |

## Upgrade trial

I installed current versions in a scratch environment and ran PR #14's backend suite: FastAPI
0.168.4, Starlette 1.11.2, Uvicorn 0.58.0, Motor 3.7.1, PyMongo 4.20.3 and cryptography 51.0.1.

- pip-audit found no known vulnerabilities.
- Every test file passed except `test_client_recovery.py`, where 7 tests failed in setup. The
  cause is one fixture line that reads `route.path` on every route; newer FastAPI includes route
  objects without it.
- This ran on Python 3.13. Python 3.11, the browser suites and the production start-up path still
  need checking.

## Secrets

Common key patterns were searched in the current files and all 85 commits. Only placeholder
database addresses matched. This does not replace GitHub secret scanning.

## What looks good

- Writes that need it run in MongoDB transactions, with checks that catch concurrent sign-out or disabling.
- Passwords use Argon2, unknown accounts take the same time to refuse, and only token digests are
  stored.
- Repeated requests are safe: enquiries, bookings and messages don't duplicate.
- Conflicting edits are caught by revision numbers and never silently overwrite.
- The app separates cached data by signed-in person, and drops it on every change of identity.
- Documents and gallery images stay private, with a token check on every media request.
- Browser suites run against a real backend and database, not mocks.

## Verdict

**Request changes** before any release. PR #14 can merge once its remaining tasks and R6 are done;
the other findings predate it. The [release workplan](../superpowers/plans/2026-12-22-release-workplan.md)
places each finding.
