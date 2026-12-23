# Project state assessment, 22 December 2026

Where Studio Suite stands and what separates it from a tagged, signed release. Companion documents:

- [Code review findings](code-review-2026-12-22.md) (`R1`–`R22`)
- [Release workplan](../superpowers/plans/2026-12-22-release-workplan.md)

This updates the state recorded in [workplan-2026-12-04.md](workplan-2026-12-04.md). Its process
rules still hold.

## Summary

**The project is not ready for a release.** `main` and PR #14 are in good shape for what they
cover, but three groups of work remain:

1. **Unbuilt product.** Steps 3–5 have not started. By the owner's rule, nothing ships until every
   page and service works on real data and is tested.
2. **Release blockers in existing code.** Shared rate limits can lock every user out at once
   (R1), backend packages have known vulnerabilities (R2), and the app's Expo SDK is too old for
   either app store (R3).
3. **No release process.** There is no tag, release workflow, changelog, version check, licence or
   signing policy, and `main` is not protected.

## Repository

| Item | State on 22 December |
| --- | --- |
| `main` | `56e7bad` (PR #13 merged). Last hosted CI run green, 4 December. |
| Open PRs | [#14](https://github.com/devcorp-by-techcorp/potential-octo-adventure/pull/14) only: step 2, Tasks 3–12. Head `40b5f59`, 26 commits, 48 files, CI green, no activity since 11 December. |
| Tags, releases, issues | None |
| Versions | `0.1.0` in web and mobile; `1.0.0` in `packages/tokens`; no root or backend version |
| Licence | None. The repository is public, so default copyright applies. |
| Branch protection | `main` reports `protected: false`, and there are no rulesets |
| Commit signing | The owner's merge commits carry a signature; the commits made by Claude do not. There is no list of trusted signers, so signatures can't be checked from the repository. |

## Progress by step

| Step | State | Left to do |
| --- | --- | --- |
| 1. Foundation (sign-in, sessions, guards) | Merged | Small leftovers, now PR #14 Task 12; native checklist never run |
| 2. Enquiries, bookings, contacts | Tasks 1–2 merged; Tasks 3–9 done on PR #14 | Task 10 (dashboard, in-session 401, cache isolation), Task 11 (verification, report), Task 12, final review |
| 3. Content, documents, client home | Not started | Design, plan, build |
| 4. Inbox and e-signature, finance, Illuminate Kids, staff | Not started; no backend services exist for finance, Kids or staff management | Design, plan, build |
| Evidence checks (planning → confirmed) | Not started, not placed in the order. Confirming a booking still returns 409 by design. | Owner decides placement |
| 5. Galleries and prints | Not started | Needs the media Worker deployed and backend code to issue its gallery tokens (R15) |
| Native app | Never run on a device or simulator | Expo SDK upgrade, then the device checklist |
| App web build | Works locally and in CI; not deployed anywhere | Hosting decision |

These app areas still use seeded data on PR #14: Dashboard, Content, Documents, Finance, Staff, Kids, and
the client's Home, Documents, Profile, Gallery, Prints and Inbox. In the app, Luma answers from
a built-in script unless `EXPO_PUBLIC_LUMA_ENDPOINT` is set.

PR #14 housekeeping: its description still says "no code changed", and five Codex review threads
are answered with fixes but not resolved.

## Checks run for this assessment

Run in a cloud container on Python 3.13 (CI uses 3.11) with MongoDB 7.0.16 as a replica set.

| Check | `main` `56e7bad` | PR #14 `40b5f59` |
| --- | --- | --- |
| Backend lint (ruff) | Pass | Pass |
| Backend tests | **1 failure** (an intermittent test fault, R11) | Pass |
| Database schema manifest | Current | Current |
| Workspace build, web lint, mobile typecheck | Not run | Pass |
| Design token and design source checks | Not run | Pass |
| Mobile unit suites (finance, API client, session, query) | Not run | 280 passed |
| Mobile browser suites | Not run | `auth` 76, `kids` 88, `studio` 70, `studio-data` 511 passed; `screens` 125 clean, 0 with findings |
| Media Worker tests, infrastructure tests | Not run | Pass |
| Web gallery theme, web portal shell | Not run | Pass |
| Web application browser regressions | Not run | Pass |

- **One rerun.** The first `studio` run had 1 failure in 70, because a reproduction script of mine
  reset the same fixture database while it ran. Run alone, all 70 passed.
- **Not checked:** the production web image build, any deployed environment, and any device.

## Owner decisions

The first three affect the plan's order; the rest can wait for their milestone.

1. **Where the evidence checks go.** Recommended: straight after step 3, because step 4's
   agreements and payments feed them.
2. **When to upgrade Expo.** Recommended: right after PR #14 merges, before steps 3–5 add screens.
3. **What `v1.0.0` includes.** The current rule means web, API and native apps together. If the
   store apps may follow later, the web and API release no longer waits for native work.
4. **Who signs releases, and with which key.** The key must be the owner's, held outside cloud
   sessions.
5. **A licence**, or an explicit "all rights reserved" notice, since the repository is public.
6. **Items already public.** `docs/deployment.md` includes Railway project, environment and
   service IDs, and other files hold the preview hostname and staff-style email addresses. Making
   the repository private is the simplest full answer.
7. Still open from 4 December: the Claude Design bundle, Prints in the client "More" menu, and
   the wage cash-flow patch.
