# Device testing and the Expo SDK upgrade — design

Status: earlier plan, kept for its decisions. Written 12 December 2026 as a draft for owner review;
nothing in it has been built.

> **Check against the current code before using this.** Since it was written:
>
> - Step 2's tasks have been finished on SDK 51, so the order of work in section 7 no longer applies.
> - The web app is now served at `/app` on the website's own origin, so the separate `app-web`
>   service in section 4 may not be needed.
> - The [release workplan](../plans/2026-12-22-release-workplan.md) now sets when the Expo upgrade
>   happens.

## Why

Nobody but the owner will use the app until the production release, and nothing is released until
every page works (see `docs/development/app-work-plan.md`). The owner still needs to try each
step on a real handset as it lands, to judge:
- workflows;
- functionality and features;
- whether the design and layout are right.

Today that is impossible:
- the Expo app is deployed nowhere;
- it has never run on a device;
- the Play Store build of Expo Go only runs the latest SDK, and the app is on SDK 51.

**The devices:**
- **Now:** a Samsung Galaxy S26 Ultra (Android).
- **Later:** an iPhone, which is the likely primary handset for the primary user after release.

## Owner decisions (12 December 2026)

- **Upgrade the Expo SDK to the latest stable release (58)**, even though it isn't needed for
  release yet: "a necessary evil".
- **Use Expo's build service (EAS) for a private Android test build**, pointed at a hosted test
  backend.
- **Sequencing (option 1):**
  1. Step 2 finishes Tasks 1–2, its backend-only tasks.
  2. Then come the upgrade and the device-testing setup.
  3. Step 2 Tasks 3–11 then resume on SDK 58, after a refresh of their plan.
- **iPhone testing comes later.** It needs an Apple Developer account, and the SDK upgrade must
  land first.

## Goals

1. **The app is on Expo SDK 58** (React Native 0.88, React 19.3, react-native-web 0.21):
   - on web, Android and iOS;
   - every existing check still passes, with the same counts: backend, typecheck, finance,
     api-client, session-state, auth, screens, kids and studio.
2. **An installable Android test build** of the real app (not Expo Go) on the S26 Ultra. Later
   reviewed changes that touch only JavaScript arrive as over-the-air updates, with no reinstall.
3. **A hosted test backend with its own isolated database**, holding only fictional data, which
   both the phone build and a hosted desktop web build talk to.
4. **A hosted desktop web build of the Expo app**, so the owner can check desktop layouts in a
   normal browser.
5. **A short on-device checklist for every step:**
   - the owner runs it;
   - the results go into that step's test report;
   - the step-1 native checklist (`test_reports/2026-11-15-app-foundation.md`) is the first one.

## Non-goals

- App Store or Play Store releases, store listings and production deployment.
- iPhone builds in this workstream.
- Retiring the Vite `web/` portal.
- Automated tests on a physical device (for example Maestro on EAS). These may come later.
- Changes to app features. The upgrade changes versions and whatever code the new versions
  require, nothing else.

## Anti-goals (failure even if it "works")

- **The test environment can reach production or preview data**, or the test database holds real
  client details.
- **Secrets end up in the public repo.** That includes Expo tokens, database URIs and keys.
- **An existing test is deleted or weakened to get the upgrade green.**
- **The upgrade lands as one giant unverifiable jump.**

## Constraints

- **Standing rules apply:**
  - draft PRs only;
  - flag any CI, `railway.toml` or Railway settings change before making it;
  - no secrets in the repo;
  - the `cf` CLI with `NODE_USE_ENV_PROXY=1`;
  - Wrangler only for `infra/media-worker`.
- **SDK 58 needs Node ≥ 22.13.** CI's `node-version: "22"` resolves to the latest 22.x, so no CI
  change is needed for that.
- **The app already sets `newArchEnabled: true`.** SDK 55 and later have no legacy architecture.
- **Native uses bearer tokens and `EXPO_PUBLIC_API_URL`; web uses same-origin cookies.**
  `src/api/apiBase.ts` refuses a native build without the URL. So:
  - the hosted web build must be served from the same origin as `/api`, as `web/` does with
    Caddy;
  - native builds need an HTTPS API origin at build time.
- **Phase 3 writes need transactions,** so the test database must sit on a replica set or Atlas
  cluster.

## Approaches considered

**Getting the app on the phone:**

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| A. EAS internal Android build plus a hosted test backend | Needs an Expo account, a build token and Railway changes. It is the real app, and updates arrive over the air. | **Chosen** |
| B. Expo Go loaded from a dev server in a cloud session | The cheapest on paper, but this container is unreachable without a tunnel, sessions are temporary, and it isn't the real app. | Dropped |
| C. Upgrade the SDK first, then A | It delays the first look at the phone by an upgrade workstream, but iPhone needs the upgrade anyway. | **Chosen, combined with A** |

**Sequencing against step 2:**

| Option | Trade-off | Outcome |
| --- | --- | --- |
| 1. Pause step 2 after Tasks 1–2, upgrade and set up, then resume | The step-2 screens arrive later, but each lands on the phone as it is built. | **Chosen** |
| 2. Finish step 2 on SDK 51, then upgrade | No device testing of step 2, and every new screen is upgraded twice. | Rejected |
| 3. Upgrade on a parallel branch | Both touch the same app files and the lockfile: conflicts and double testing. | Rejected |

## The design

### 1. The SDK upgrade, one release at a time

- **Hops:** 51 → 52 → 53 → 54 → 55 → 56 → 57 → 58. This follows Expo's advice to go one SDK
  at a time.
- **Each hop:**
  1. Read that SDK's upgrade notes.
  2. Run `pnpm expo install expo@^5X.0.0 --fix` in `apps/mobile`, then apply the release's
     required code changes.
  3. Run the typecheck and the full `pnpm e2e:mobile`, and get it green with the same per-suite
     counts.
  4. Commit.
- **A hop that cannot go green stops and is reported. It is never skipped.**
  - The work stops at the last green SDK and the owner is told what blocks it, with options.
  - My call: device testing may then go ahead from that last green SDK if it is 54 or later,
    because Android builds work from there. iPhone still waits for the full upgrade.
- **Version facts are checked at each hop.** The React Native, React and react-native-web
  versions above come from Expo's SDK table on 12 December 2026. Each hop checks them against
  that release's notes, not this document.
- **"Same counts":** every app suite is a node or Playwright browser script (`apps/mobile/e2e/`),
  not a test runner tied to the SDK. The build helper (`e2e/build.js`) may change with the
  export command, but no assertion is removed or weakened.
- **Web export mode (my call):** `app.json` sets `web.output: "single"` explicitly, so the export
  stays a single-page app that Caddy can serve with a fallback to `index.html`. The app uses no
  Expo Router API routes. If a later SDK forbids `single`, the hop stops and is reported.
- **Known large changes along the way:**
  - React 19 and its types;
  - Expo Router majors, with changes to typed routes and layouts;
  - react-native-web 0.21;
  - react-native-screens, safe-area-context and svg majors;
  - `expo-secure-store` and `expo-splash-screen` API changes;
  - the Metro config in a pnpm monorepo.
- **The browser suites are the safety net.** They run the real web build against the real
  backend. Native-only breakage is caught by the first device build (section 2).
- **`@tanstack/react-query`** isn't installed yet. Step 2 Task 3 adds it after the upgrade, at a
  React 19-compatible version.

### 2. The EAS Android test build

- **The Expo account and project** are the owner's own:
  - the project is linked with `eas init`, which writes `extra.eas.projectId` to `app.json`;
  - the project ID is not a secret.
- **The token:** builds and updates are started from cloud sessions using an `EXPO_TOKEN`:
  - it is saved as an environment secret through the secure credential form, never in chat or
    the repo;
  - the session's network needs `api.expo.dev`, and may need related Expo hosts, which are
    flagged when the proxy blocks them.
- **`eas.json`** gets one profile, `device-test`:
  - `android.buildType: "apk"`;
  - `distribution: "internal"`;
  - `channel: "device-test"`;
  - `env.EXPO_PUBLIC_API_URL` and `env.EXPO_PUBLIC_WEB_URL`, set to the hosted test web origin
    (section 4). These are public values, not secrets.
- **Over-the-air updates:**
  - `expo-updates` is added, with a fingerprint-based `runtimeVersion`. A JavaScript-only change
    then ships with `eas update --channel device-test`, and any native change forces a new build.
  - After each reviewed task, the controller publishes an update and tells the owner.
  - When a new build is needed, the controller posts the install link instead.
- **Installing on the phone:**
  - The owner opens the EAS install link on the S26 Ultra and allows installs from that source
    once.
  - The build's Android package is `studio.illuminate.app`, as in `app.json`.

### 3. The hosted test backend

- **Where it runs:** a new Railway environment, `device-test`, in the existing project.
  - It is created empty, **not cloned from `preview`**, so none of preview's variables or secrets
    are inherited.
  - The `backend` service settings (root, builder, start, pre-deploy, health check) are copied
    from `deploy/railway/preview.json`.
  - Every variable is set explicitly. Secrets are distinct from preview's.
- **Its database:** a new database name, `studio_suite_device_test`, on the existing
  transaction-capable cluster.
  - It is never `studio_suite`, which preview uses.
  - **It has its own database user, scoped to that one database** (my call). Preview's
    credentials can't reach the test data, and the test credentials can't reach preview's.
  - It is provisioned with `initialize_database.py --apply` by the operator.
- **The seed script (my call):** `backend/scripts/seed_device_test.py`.
  - It is idempotent.
  - It refuses to run unless the database name is exactly `studio_suite_device_test`.
  - It writes through the same document shapes as the real write paths.
- **Its data:** fictional only:
  - one staff account and one client account, created with `staff.py` and the invitation flow,
    on example-style addresses the owner chooses;
  - seeded enquiries and bookings from a committed seed script with made-up names;
  - Luma's `OPENAI_API_KEY` is left unset unless the owner wants Luma live in testing.
- **Settings:** `ENVIRONMENT=production`, so cookies and origins behave as they will at launch.
  `AUTH_ALLOWED_ORIGINS` and `CORS_ORIGINS` are set to the test web origin.
- **Approvals:** every Railway step above is flagged to the owner and done only with their
  go-ahead. Database credentials are entered privately in Railway by the owner.

### 4. The hosted desktop web build

- **A new Railway service** in `device-test`, `app-web`, built from a new
  `apps/mobile/Dockerfile`:
  - stage 1 runs `expo export --platform web`, with the pnpm workspace and the token package;
  - stage 2 serves it with Caddy, using the same `/api` reverse proxy pattern as `web/Caddyfile`,
    so cookies are same-origin.
- **One public origin:** the native build's `EXPO_PUBLIC_API_URL` points at this same origin, so
  the backend stays private and only one URL exists.
- **No search indexing:** `X-Robots-Tag: noindex` on every response.
- **No extra password gate.** Staff screens already need sign-in, the data is fictional, and a
  basic-auth gate would break the native build's API calls. The public enquiry form is reachable,
  and test enquiries are acceptable there.

### 5. Testing on the device

- **One checklist per step,** at `docs/testing/device/<step>.md`:
  - numbered actions with expected results;
  - grouped into workflows, features, and layout and design;
  - layout checks cover both portrait and landscape on the S26 Ultra, and the desktop web build.
- **The first checklist** is the step-1 native checklist, including the corrupt-saved-login step,
  plus the upgrade's smoke checks:
  - fonts and tokens render;
  - sign-in and sign-out;
  - a session survives an app restart;
  - every screen in the navigation opens.
- **Results:**
  - the owner reports results in chat, with screenshots for any problem;
  - the controller records pass/fail per item in that step's test report;
  - failures become fix tasks before the step is called done.
- **Step 2's checklist** (enquiry from the phone, triage, booking state moves, the cache cleared
  after sign-out) is written when step 2 resumes. Its native items replace the "NOT RUN" line its
  plan expects.

### 6. CI

- **No workflow change is needed for the upgrade itself.**
- **Proposed and flagged, owner to decide:** add a CI job that builds `apps/mobile/Dockerfile` and
  checks that the exported web app and the `/api` proxy serve, mirroring the existing
  `production-web` job. It is not made without approval.

### 7. Order of work

1. Step 2 Task 1 (bookings paging), then Task 2 (backend follow-ups), each reviewed and pushed.
2. The SDK upgrade, hop by hop, each hop reviewed.
3. The Railway `device-test` environment, the `app-web` service and the seeded database (each
   Railway step flagged first). This comes before EAS because the build needs the `app-web`
   origin.
4. The EAS setup: `eas.json`, `expo-updates`, and the project link (needs the owner's Expo
   account and token).
   - Signing keys are EAS-managed (my call). That avoids the risk of a lost local keystore
     blocking updates to the installed app.
5. The first Android build, installed on the S26 Ultra, and the first device checklist.
6. A refresh of step 2's plan for SDK 58 (the version line, the TanStack version and any API
   renames). Then step 2 resumes at Task 3, with an over-the-air update after each reviewed task.

### 8. Branch and PR

- **My call:** all of this continues on `claude/app-work-plan` (draft PR #8), in separate,
  clearly named commits. Step 2 resumes on top of the upgrade, so a separate branch would only
  stack.
- PR #8's description gains a device-testing section.

### 9. Costs the owner carries

- **An Expo account.** The free plan has a monthly build allowance.
  - Over-the-air updates keep builds rare.
  - The allowance is checked before the first build.
- **Railway usage** for one extra environment, with two small services.
- **Later:** the Apple Developer Program (US$99 a year) when iPhone testing starts.

## Left to the builder

- The exact code changes each SDK hop needs.
- The Dockerfile and Caddyfile details.
- The seed script's content (fictional names, `example.test`-style addresses unless the owner
  chooses otherwise).
- The checklist wording.
- The `runtimeVersion` policy details within "fingerprint".
