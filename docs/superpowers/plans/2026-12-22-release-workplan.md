# Release Workplan: Hardening and Signed Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Take Studio Suite from its 22 December state to a tagged release whose signature anyone can verify.

**Architecture:** Milestones order all remaining work. This plan details the parts that can be specified now: fixing the review findings (Tasks 1–11) and the release process (Tasks 12–14). Each unbuilt product step gets its own design and plan when it starts.

**Tech Stack:** FastAPI, MongoDB (Motor), Uvicorn, Caddy, React 19 with Vite, Expo, pnpm workspace, GitHub Actions, Git SSH signatures.

**Spec:** [assessment](../../development/assessment-2026-12-22.md) and [review findings](../../development/code-review-2026-12-22.md) (`R` numbers below)

## Milestones

| # | Milestone | Contents | Done when | Waits for |
| --- | --- | --- | --- | --- |
| A | Finish step 2 | PR #14 Tasks 10–12 ([existing plan](2026-11-18-enquiries-bookings-contacts.md)), plus Tasks 1 and 2 here | PR #14 merged by the owner, `main` green | Owner review |
| B | Hardening | Tasks 3–11 | R1, R2, R4, R5, R7–R10, R13, R14, R16, R18 and R20 closed | Task 4 needs a deployed check |
| C | Expo upgrade | Own plan: SDK 51 to a version targeting Android 36 and Xcode 26, one SDK at a time; React 19; app icon, splash and `eas.json` (R3, R22) | Every mobile suite passes; a development build opens on both platforms | A; owner's Expo account |
| D1 | Step 3 | Content, documents, client home | No seeded data on those screens | C |
| D2 | Evidence checks | Scheduling, authority, agreement and payment checks | A booking can be confirmed on real evidence | Owner agrees the order |
| D3 | Step 4 | Inbox and e-signature, finance, Illuminate Kids, staff | No seeded data on those screens | D1 |
| D4 | Step 5 | Galleries and prints; backend issuing of gallery tokens (R15) | No seeded data left in the app | Media Worker deployed |
| E | Native verification | Checklist in `test_reports/2026-11-15-app-foundation.md` plus step 2 items | Signed-off report for one iPhone and one Android device | C, D; owner's devices |
| F | Release | Tasks 12–14 | `v1.0.0` is published with a verified signature | All of the above |

B can run beside A: apart from Tasks 1 and 2, it touches no file PR #14 changes. Tasks 12 and 13
can also be built early, so the release process is rehearsed before it matters.

**R12 (email retries)** needs no new code: the owner approves two Railway scheduled jobs, running
`python notifications.py` and `python client_recovery.py` from `backend/`. Task 14 checks it.

**Not scheduled:** R17 (shared session check), R19 (index creation) and R21 (Motor to PyMongo's
async API) belong in one database-layer plan. Do it before Motor support ends on 14 May 2027.

## Global Constraints

- Nothing ships until every page and service works on real data and is tested. Release candidates are tagged but not deployed to customers.
- Planning → confirmed stays a 409 until milestone D2.
- `_ds/` is hash-verified: never edit it.
- The repository is public: never commit secrets, private keys, or a signer's personal email address.
- Production runs Python 3.11, and CI uses 3.11 and Node 22.
- Changes to `railway.toml` files or Railway settings need the owner's approval first.
- Every PR is a draft for the owner to review and merge. Never skip a test or rewrite another branch's history.
- Backend lines are at most 100 characters; don't run `ruff format` across the repository.

Start MongoDB with `bash backend/tests/start_mongodb.sh` and export
`TEST_MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=phase3'` before backend tests. Browser
suites use the same value in `BROWSER_MONGODB_URI`. Run only one mobile browser suite at a time:
they share a database.

## Review Focus

1. A visitor sends a forged `X-Forwarded-For`: the limit must still apply to their real address. (Task 4)
2. A real owner signs in while someone else is guessing their password: the sign-in must work. (Task 5)
3. The public web address isn't configured when a native user issues an invitation: nothing may be saved or revoked. (Task 7)
4. An enquiry arrives while staff are typing a note: the note must stay. (Task 1)
5. A tag is signed by an unlisted key, or points at a commit that isn't on `main`: no release may be created. (Task 13)

---

### Task 1: Keep unsaved triage notes (R6)

This changes a PR #14 file, so do it on that branch with the owner's permission, or straight after it merges.

**Done:** built on the PR #14 branch and merged with it (`589f0b4`, 23 December 2026).

**Files:**
- Modify: `apps/mobile/app/(admin)/inquiries.tsx`
- Test: `apps/mobile/e2e/studio-data.js`

**Interfaces:**
- Consumes: the pattern in `apps/mobile/app/(admin)/bookings.tsx:61-71`
- Produces: `EnquiryReader` and `Triage` accept `onDirtyChange?: (dirty: boolean) => void`

- [x] **Step 1: Write failing tests** in a new section, `Inquiry unsaved draft`. Seed `Older Ann` and `Newest Bea`, open Inquiries at 1280×800, and type `Unsaved words` in `Private studio note`. Run three cases, each on a fresh page:

```js
// click "Older Ann"; type "Older" in "Search enquiries"; seed a third enquiry, then refetch the list
ok(T(`${how} keeps the unsaved note`), (await noteBox(p).inputValue()) === 'Unsaved words');
// after the click case only
ok(T('a refused switch says why'), (await bodyText(p)).includes('Save, discard or reconcile your changes first.'));
```

  At 390×844, press `All inquiries` with an unsaved note and make both assertions.
- [x] **Step 2:** Run `node e2e/build.js && node e2e/run.js studio-data` in `apps/mobile`. Expected: the new checks fail with an empty note.
- [x] **Step 3: Implement.** `Triage` reports dirty when `changes !== null` or a conflict is open, and `false` on unmount. `Inquiries` pins `chosen` to the open enquiry while dirty, and refuses to switch or go back with the notice above. Add a `Discard changes` button to `Triage`, shown only when there are changes, that restores the saved values.
- [x] **Step 4:** Rebuild and rerun. Expected: 0 failed. Then run `pnpm typecheck:mobile`.
- [x] **Step 5:** Commit: `fix(mobile): keep unsaved triage notes when the open enquiry changes`

### Task 2: Fix the intermittent bookings test (R11)

**Files:**
- Modify: `backend/tests/test_bookings.py:368`

- [x] **Step 1:** Prove the cause: `'2026-12-22T06:49:47Z' > '2026-12-22T06:49:47.016000Z'` is `True` in Python, although the first is earlier.
- [x] **Step 2:** Compare times, not text:

```python
stamps = [datetime.fromisoformat(item["updated_at"]) for item in items]
assert stamps == sorted(stamps, reverse=True)
```

- [x] **Step 3:** Run `.venv/bin/pytest -q tests/test_bookings.py` in `backend`. Expected: all pass.
- [x] **Step 4:** Commit: `test(backend): compare booking timestamps as times`

### Task 3: Upgrade and lock backend packages (R2, R10)

**Files:**
- Create: `backend/requirements.in`, `backend/requirements-dev.in`
- Modify: `backend/requirements.txt`, `backend/requirements-dev.txt` (now generated), `backend/tests/test_client_recovery.py:60`, `.github/workflows/ci.yml`, `docs/deployment.md`

**Interfaces:**
- Produces: Uvicorn 0.31 or later, which Task 4 needs for network ranges

- [x] **Step 1:** Move today's direct dependencies into the `.in` files. Use the versions from the review's upgrade trial as minimums: `fastapi>=0.168.4`, `uvicorn>=0.58.0`, `motor>=3.7.1`, `pymongo>=4.20.3,<5`, `cryptography>=51.0.1`. Keep `playwright==1.58.0`.
- [x] **Step 2:** Generate both locks for production's Python:

```bash
uv pip compile --python-version 3.11 --generate-hashes requirements.in -o requirements.txt
uv pip compile --python-version 3.11 --generate-hashes -c requirements.txt requirements-dev.in -o requirements-dev.txt
```

- [x] **Step 3:** Install in a new Python 3.11 environment and run `pytest -q`. Expected: only `test_client_recovery.py` errors, with `'_IncludedRouter' object has no attribute 'path'`.
- [x] **Step 4:** In that fixture, check for the route with `BASE + "/status" in app.openapi()["paths"]`. Rerun. Expected: all pass.
- [x] **Step 5:** In the CI backend job, after installing, add `pip install pip-audit==<current version>` and `pip-audit --require-hashes -r requirements.txt`. Expected locally: `No known vulnerabilities found`.
- [x] **Step 6:** Run `ruff check .`, `python export_database_schemas.py --check`, `python web/tests/run_browser.py` and `pnpm e2e:mobile`. Expected: all pass. Then start `python deploy_server.py` against the local database and expect 200 from `/api/ready`.
- [x] **Step 7:** Document the two compile commands in `docs/deployment.md`. Commit: `build(backend): upgrade vulnerable packages and lock with hashes`

### Task 4: Give each visitor their own rate limit (R1)

Depends on Task 3. A local trial with Caddy 2.10.2 and Uvicorn 0.58 recovered the real address and
ignored a forged one. With Uvicorn 0.25 the same settings had no effect.

**Files:**
- Modify: `web/Caddyfile`, `backend/deploy_server.py`, `docs/deployment.md`, `docs/entry-page.md`, `deploy/railway/web.env.example`, `deploy/railway/backend.env.example`
- Test: `backend/tests/test_deploy_server.py`, `web/tests/production_server.py`

**Interfaces:**
- Produces: `build_config(port: int) -> uvicorn.Config` in `deploy_server.py`; web variable `TRUSTED_PROXY_RANGES` (space-separated); backend variable `FORWARDED_ALLOW_IPS` (comma-separated, read by Uvicorn)

- [x] **Step 1: Write failing backend tests.** Serve `build_config` on a free port with `FORWARDED_ALLOW_IPS=127.0.0.0/8` and an app that returns `request.client.host`:

```python
assert seen("6.6.6.6, 203.0.113.9, 127.0.0.1") == "203.0.113.9"   # forged first entry ignored
monkeypatch.setenv("FORWARDED_ALLOW_IPS", "10.0.0.0/8")
assert seen("203.0.113.9") == "127.0.0.1"                          # untrusted sender ignored
monkeypatch.setenv("FORWARDED_ALLOW_IPS", "*")
with pytest.raises(RuntimeError, match="FORWARDED_ALLOW_IPS"):
    build_config(8000)
```

- [x] **Step 2:** Run them. Expected: FAIL, `build_config` not defined.
- [x] **Step 3:** Add `build_config`, which refuses `*`, and use it in `main()`. In the Caddyfile's global options add:

```
servers {
	trusted_proxies static {$TRUSTED_PROXY_RANGES:127.0.0.1/32}
	trusted_proxies_strict
}
```

- [x] **Step 4:** Extend `production_server.py` so its fake upstream returns `X-Forwarded-For`. With `TRUSTED_PROXY_RANGES=10.0.0.0/8`, a request carrying `X-Forwarded-For: 6.6.6.6` must reach the upstream without `6.6.6.6`. Build the image and run with `--image`. Expected: `Production routing smoke test passed`.
- [ ] **Step 5: Owner-gated.** On a non-production Railway deployment, record the address ranges of Railway's edge and of the web service. Set both variables, listing both ranges in `FORWARDED_ALLOW_IPS`. Then, from two different networks, use up one visitor's enquiry limit and confirm that the other still gets 201 and that a forged header doesn't reset the first.
- [ ] **Step 6:** Replace the proxy sections in both docs with the measured ranges and this test. Commit: `fix(deploy): apply rate limits to the visitor, not the proxy`
  Committed, with the test and how to measure. The ranges themselves wait for Step 5.

### Task 5: Stop strangers locking accounts out (R7)

**Files:**
- Modify: `backend/auth.py`, `backend/client_auth.py`, `docs/studio-authentication.md`
- Test: `backend/tests/test_auth.py`, `backend/tests/test_client_invitations.py`

**Interfaces:**
- Produces: `sign_in_budget(database, request, email, collection) -> None`; `refund_sign_in(database, request, email, collection) -> None` in `auth.py`, used by staff and client sign-in

Limits for each 15-minute window: 20 per address (unchanged), 5 per email **and** address, and 50 per email from all addresses.

- [x] **Step 1: Write failing tests** for staff and client sign-in, setting each request's address through the ASGI transport's `client` argument:

```python
# five wrong passwords from 203.0.113.1, then:
assert (await sign_in("203.0.113.1", RIGHT)).status_code == 429
assert (await sign_in("203.0.113.2", RIGHT)).status_code == 200
# in a new test: ten correct sign-ins from one address
assert {r.status_code for r in results} == {200}
# in a new test: 50 wrong passwords spread over 10 addresses, then from an 11th
assert (await sign_in("203.0.113.11", RIGHT)).status_code == 429
```

- [x] **Step 2:** Run them. Expected: FAIL.
- [x] **Step 3:** Implement. Count before checking the password, as now, so parallel guesses can't slip through; after a correct password, `refund_sign_in` takes 1 off all three counters. Recovery limits don't change.
- [x] **Step 4:** Run both files. Expected: PASS. Update any existing test that relied on five attempts per email from one address, without weakening its assertion.
- [x] **Step 5:** Update the limits in the docs. Commit: `fix(auth): stop one visitor locking another's account`

### Task 6: Close the database health leak (R8)

**Files:**
- Modify: `backend/db.py:112-137`, `README.md`
- Test: `backend/tests/test_health.py`

- [x] **Step 1:** Change the two `/api/health/db` tests to expect exactly `{"ok": True, "status": "connected"}`, and, when the database is down, exactly `{"ok": False, "status": "unreachable"}`.
- [x] **Step 2:** Run `pytest -q tests/test_health.py`. Expected: 2 failed.
- [x] **Step 3:** Return only those fields from `check_database_connection()`. Log the exception's class name at warning level, not its message.
- [x] **Step 4:** Rerun. Expected: all pass. Update the README's description.
- [x] **Step 5:** Commit: `fix(backend): remove database details from the public health check`

### Task 7: Make native invitations safe (R4)

**Files:**
- Modify: `backend/config.py`, `backend/client_access.py:201-256`, `deploy/railway/backend.env.example`, `docs/client-invitations.md`
- Test: `backend/tests/test_bearer_sessions.py`

**Interfaces:**
- Produces: `Settings.public_web_origin: str | None = None`, which must be one of `AUTH_ALLOWED_ORIGINS` when set; `invitation_origin(request: Request) -> str` in `client_access.py`

- [x] **Step 1: Write failing tests** using a bearer token and no `Origin`:

```python
# PUBLIC_WEB_ORIGIN set to ORIGIN
assert response.status_code == 200
assert response.json()["link"].startswith(ORIGIN + "/client/accept#")
# PUBLIC_WEB_ORIGIN unset, with one invitation already pending
assert response.status_code == 503
assert response.json()["detail"] == "Client invitations are not configured for the app yet."
assert await pending_ids() == [first_invitation_id]
```

- [x] **Step 2:** Run them. Expected: FAIL with `KeyError: 'origin'`.
- [x] **Step 3:** Implement. Cookie sessions keep using their verified `Origin`; bearer sessions always use the setting, even if they send an `Origin`. Call `invitation_origin` before the transaction.
- [x] **Step 4:** Run this file and `test_client_invitations.py`. Expected: PASS.
- [x] **Step 5:** Commit: `fix(backend): issue invitations from native sessions without a web origin`

### Task 8: Remove the broken web revoke button (R5)

"Client enquiry access", on the same page, already lists and revokes this access correctly.

**Files:**
- Modify: `web/src/pages/StudioInvitations.jsx`
- Test: `web/tests/client_invitations.py`

- [x] **Step 1:** In the browser test, after a client accepts, assert that `Revoke this accepted access` has count 0. Then press `Revoke enquiry access`, expect `Client access revoked.` on the page, and expect the client's `GET /api/client/enquiries/{id}` to stop returning 200.
- [x] **Step 2:** Run `python web/tests/run_browser.py`. Expected: FAIL on the count.
- [x] **Step 3:** Remove the "Accepted access" section, `revokeGrant`, `grants` and the `client-access` request from `StudioInvitations`.
- [x] **Step 4:** Rerun, then `pnpm lint:web`. Expected: PASS.
- [x] **Step 5:** Commit: `fix(web): remove a revoke button that did not revoke`

### Task 9: Add browser protections and a size limit at the proxy (R13, R14)

**Files:**
- Modify: `web/Caddyfile`
- Test: `web/tests/production_server.py`

- [x] **Step 1: Write failing checks** on `/` and `/studio`:

```python
assert headers["Strict-Transport-Security"] == "max-age=31536000"
assert headers["X-Frame-Options"] == "DENY"
csp = headers["Content-Security-Policy"]
assert "frame-ancestors 'none'" in csp and "script-src 'self'" in csp
assert request(port, "/api/auth/session", "POST", {}, body=b"0" * (12 * 1024 * 1024))[0] == 413
```

- [x] **Step 2:** Run against the built image. Expected: FAIL, header missing.
- [x] **Step 3:** Add the headers and `request_body { max_size 11MB }`; document uploads allow 10 MB by default. Start from this policy:

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://images.unsplash.com; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

- [x] **Step 4:** Rerun. Then open the landing page, Luma, studio sign-in, documents and client recovery from the built image. Expected: no CSP violation in the console. Widen a directive only for a violation you saw, and record why.
- [x] **Step 5:** Commit: `feat(web): add security headers and a request size limit`

### Task 10: Close the small gaps (R16, R18, R20)

**Files:**
- Modify: `backend/studio_enquiries.py` (`update_enquiry`), `backend/client_access.py` (`issue`, `revoke`, `client_bookings`), `apps/mobile/src/api/client.ts`
- Test: `backend/tests/test_studio_enquiries.py`, `backend/tests/test_client_invitations.py`, `apps/mobile/e2e/api-client.js`

**Interfaces:**
- Consumes: `fence_staff_write(database, request, identity, session)` from `backend/auth.py`

- [x] **Step 1: Write failing tests.** For each of the three writes, disable the staff account after `require_staff_write` but before the write, by overriding that dependency: expect a refusal and an unchanged record. For a client with 101 active grants, the booking from the newest grant must be returned. In the app client, a 200 response with the body `<html>` must reject with an `ApiError` of kind `unavailable`.
- [x] **Step 2:** Run them. Expected: FAIL.
- [x] **Step 3:** Run each write in a transaction that calls the fence first. In `client_bookings`, sort grants by `granted_at` descending before the limit.
- [x] **Step 4:** Rerun, then the full backend suite. Expected: PASS.
- [x] **Step 5:** Commit: `fix: recheck staff sessions on every write and handle bad responses`

### Task 11: Audit JavaScript and pin the build (R9, R10)

**Files:**
- Modify: `package.json`, `web/package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`, `web/Dockerfile`

- [x] **Step 1:** Upgrade `react-router-dom` so `react-router` is at least 7.18.5, and `vite` to at least 6.4.6 within version 6. Add root `pnpm.overrides` for the build tools: `tar@<7.5.19` to `^7.5.19`, `cross-spawn@<6.0.7` to `^6.0.7`, and `cross-spawn@>=7.0.0 <7.1.0` to `^7.1.0`.
- [x] **Step 2:** Run `pnpm install && pnpm audit --audit-level critical`. Expected: exit 0. List the remaining high advisories and their packages in the PR; milestone C should clear most of them.
- [x] **Step 3:** Add `pnpm audit --audit-level critical` to the web job. After milestone C, tighten it to `high`.
- [x] **Step 4:** Pin every GitHub Action to a full commit SHA with its version in a comment, and both Docker base images to a digest. Add `.github/dependabot.yml` with weekly updates for `github-actions`, `docker`, `pip` and `npm`.
- [x] **Step 5:** Run `pnpm build`, `pnpm lint:web`, every browser suite and the image check. Expected: PASS. Commit: `build: patch web packages, pin CI and audit dependencies`

### Task 12: One version and a changelog

**Files:**
- Create: `scripts/check-release-version.mjs`, `scripts/check-release-version.test.mjs`, `CHANGELOG.md`
- Modify: `package.json`, `.github/workflows/ci.yml`

**Interfaces:**
- Produces: `node scripts/check-release-version.mjs [tag]`; exit 0 when versions match, 1 with the mismatched files listed

- [x] **Step 1: Write failing tests** with `node:test` on temporary copies of the version files:
  - all `1.2.3` with tag `v1.2.3` or `v1.2.3-rc.1` exits 0;
  - `app.json` at `1.2.2` exits 1 and names `apps/mobile/app.json`;
  - tag `v1.2.4` exits 1; tag `1.2.3` exits 1;
  - no `## [1.2.3]` heading in the changelog exits 1 when a tag is given.
- [x] **Step 2:** Run `node --test scripts/check-release-version.test.mjs`. Expected: FAIL, module not found.
- [x] **Step 3:** Implement. Compare the root, web and mobile `package.json` files and `expo.version` in `app.json`; add a root version of `0.1.0`. `packages/tokens` keeps its own version. Start the changelog with an `Unreleased` section covering steps 1 and 2.
- [x] **Step 4:** Run the tests, then the script with no tag. Expected: PASS, exit 0. Add both to CI.
- [x] **Step 5:** Commit: `build: check release versions and start a changelog`

### Task 13: Release only from a verified signed tag

The verification command was tried locally: a listed key passed, and an unlisted key, an unsigned tag and a lightweight tag all failed.

**Files:**
- Create: `scripts/verify-release-tag.sh`, `scripts/tests/verify_release_tag_test.sh`, `.github/workflows/release.yml`, `.github/allowed_signers`, `docs/releasing.md`
- Modify: `.github/workflows/ci.yml` (add `workflow_call`, and run the script test)

**Interfaces:**
- Consumes: `check-release-version.mjs` from Task 12
- Produces: `scripts/verify-release-tag.sh <tag> <allowed-signers-file>`; exit 0 only for a trusted, signed tag on `origin/main`

- [ ] **Step 1: Owner-gated.** The owner creates a release signing key outside cloud sessions, preferably on a hardware key, and supplies only the **public** half. Commit it as `release-signer namespaces="git" ssh-ed25519 AAAA…`, using that name rather than an email address. Add the same key to the owner's GitHub account as a signing key.
- [x] **Step 2: Write failing script tests** in a temporary repository with two throwaway keys. A tag signed by the listed key on `main` passes. These fail: a tag signed by the other key, an unsigned annotated tag, a lightweight tag, and a correctly signed tag on a commit outside `main`.
- [x] **Step 3:** Implement the script with `git merge-base --is-ancestor` and:

```bash
git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$2" verify-tag "$1"
```

- [x] **Step 4:** Run `bash scripts/tests/verify_release_tag_test.sh`. Expected: `5 passed, 0 failed`.
- [x] **Step 5:** Write `release.yml`, triggered by `v*` tags, with read-only permissions by default:
  1. **verify:** full checkout; take `allowed_signers` from `origin/main`, not the tag; run both release scripts.
  2. **ci:** call `ci.yml` on the tagged commit.
  3. **publish:** only after both pass, with `contents: write`, `id-token: write` and `attestations: write`. Build the web files and a source archive, create an SPDX SBOM and `SHA256SUMS`, attest them with `actions/attest-build-provenance`, and create a **draft** GitHub release from the changelog. Mark `-rc.` tags as prereleases.
- [ ] **Step 6: Owner-gated.** Add rulesets. `main`: require a PR and the four CI checks; block force pushes and deletion. `v*` tags: only the owner can create them; nobody can move or delete them.
- [x] **Step 7:** Write `docs/releasing.md`: how to cut, verify and roll back a release, and what to do if the key is lost or exposed. Commit: `ci: publish releases only from verified signed tags`

### Task 14: Rehearse, then release

The owner runs the tag commands: the signing key never enters a cloud session.

- [ ] **Step 1: Rehearse early**, once Tasks 12 and 13 are merged. Bump every version to `0.2.0` by PR, then the owner runs:

```bash
git switch main && git pull --ff-only
git tag -s v0.2.0-rc.1 -m "Studio Suite 0.2.0-rc.1"
git verify-tag v0.2.0-rc.1 && git push origin v0.2.0-rc.1
```

  Expected: a draft prerelease with checksums, SBOM and attestation, and GitHub shows the tag as `Verified`. Don't deploy it.
- [ ] **Step 2: Release gate.** All of these are true, with links recorded in `test_reports/<date>-v1.0.0-release.md`:
  - milestones A–E are done, and no critical or high finding is open;
  - no app screen reads seeded data;
  - every suite and both dependency audits pass on the release commit;
  - the two-visitor test from Task 4 passes on the deployed candidate;
  - failed emails are retried on a schedule the owner approved (R12);
  - a database backup has been restored successfully, and the previous version redeployed successfully;
  - Android and iPhone checklists are signed off, and store builds are accepted for internal testing.
- [ ] **Step 3:** Bump to `1.0.0` by PR. The owner signs and pushes `v1.0.0-rc.1`. Deploy it to a non-production environment and test it end to end. For any fix, merge a PR and tag `-rc.2`; never move a tag.
- [ ] **Step 4:** The owner signs `v1.0.0` on **the same commit** as the accepted candidate, then checks the draft release and publishes it.
- [ ] **Step 5:** From a fresh clone, run `scripts/verify-release-tag.sh v1.0.0 .github/allowed_signers` and `gh attestation verify <file> --repo devcorp-by-techcorp/potential-octo-adventure`. Expected: both succeed. Deploy that tag to production and expect `{"ok":true}` from `/api/ready`.

## Owner actions, in the order they block work

1. Review PR #14 when Tasks 10–12 finish, and say whether Task 1 can be pushed to its branch.
2. Approve the Task 4 Railway settings and the R12 scheduled jobs, and provide a non-production deployment.
3. Agree the Expo upgrade timing and the evidence checks' place in the order.
4. Create the release signing key and the rulesets.
5. Set the media Worker secret and Cloudflare token, needed for step 5.
6. Provide devices and store accounts for native verification.
