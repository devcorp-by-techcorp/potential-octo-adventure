# Local app development

How to run the Expo app against a local backend, on web or native, with development accounts.
Development only: nothing here applies to production.

## 1. MongoDB replica set

Client invitations use transactions, so MongoDB must be a replica set. Start Docker
(`dockerd` on a Linux host without Docker Desktop), then run the disposable pinned set:

```bash
sudo dockerd &                         # skip if Docker is already running
bash backend/tests/start_mongodb.sh    # mongo:7.0.16, replica set "phase3", port 27017
```

The connection string is `mongodb://127.0.0.1:27017/?replicaSet=phase3`.

## 2. Backend with a development `.env`

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
```

Set at least these in `backend/.env`:

```
ENVIRONMENT=development
MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=phase3
MONGODB_DB_NAME=studio_suite_dev
AUTH_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:8081
CORS_ORIGINS=http://localhost:5173,http://localhost:8081
```

`http://localhost:8081` is the Expo web dev server. Native requests send no `Origin` header, so
they need no entry in either list. Then start the API:

```bash
uvicorn server:app --reload --host 0.0.0.0 --port 8000
```

`--host 0.0.0.0` lets a phone or emulator on the same network reach it. Check
`curl http://localhost:8000/api/health`.

## 3. Development accounts

```bash
cd backend && python seed_dev_accounts.py
```

It prompts for a staff password and a client password (12 or more characters, read with
`getpass`; never passed as arguments). It refuses to run when `ENVIRONMENT=production`, and uses
only real paths: staff are provisioned as `staff.py` does, and the client is created by a public
enquiry, a staff invitation and invitation acceptance. Defaults are `staff@example.test` and
`client@example.test`; override with `--staff-email` and `--client-email`.

Re-running finishes whatever an earlier run left undone and prints what it created and what was
already there. It never changes an existing password, so type the ones you used before if
something is still missing. A complete seed is left exactly as it is. The seed refuses a client
address whose account it didn't create and that has no enquiry.

## 4. The app

```bash
cp apps/mobile/.env.example apps/mobile/.env
pnpm install --frozen-lockfile
pnpm mobile
```

The root `package.json` moves `tar` to version 7 because version 6 has a critical vulnerability.
Expo SDK 51's command-line tool expects version 6, so `patches/` fixes how it loads `tar`; without
that, `expo prebuild` fails. Remove the patch with the Expo upgrade: pnpm stops with
`ERR_PNPM_UNUSED_PATCH` once that version of the tool is gone.

| Target | `EXPO_PUBLIC_API_URL` |
| --- | --- |
| Web (press `w`) | `http://localhost:8000` |
| Native on a LAN (simulator, emulator or device) | `http://<machine-ip>:8000` |

On native the URL is required; outside development it must be HTTPS. An Android emulator
reaches the host at `http://10.0.2.2:8000`. `EXPO_PUBLIC_WEB_URL` is the origin of the Vite web portal that
serves `/client` (`http://localhost:5173` in the example); it powers the client "Forgotten
password?" link, which is hidden when the variable is unset. The Studio role shows a note instead:
staff passwords are reset by the studio operator. Restart Expo after changing `.env`.

Web uses cookie sessions and so needs the origins in step 2. Native uses bearer tokens held in the
platform secure store.

## 5. Manual native check

1. Sign in as staff: it lands on the studio area.
2. Kill the app and relaunch: it is still signed in.
3. Sign out: it returns to marketing.
4. Sign in as the client: it lands on the client portal.

Then the step-2 checks (enquiries, bookings and contacts):

5. **An enquiry from the phone.** Signed out, on the marketing page, tap "Begin an enquiry". The
   calendar starts from today's date in Melbourne, even if the phone is set to another time zone.
   Pick a date, fill in the details, tick the consent box and send. The receipt shows an `IS-…`
   reference.
6. **Triage.** Sign in as staff and open that enquiry in Inquiries. "Received" shows the correct
   time in Melbourne. Change the status, add a note and tap "Save changes": "Changes saved."
   appears, and both are still there after leaving the screen and coming back.
7. **A booking state move.** On the same enquiry, tap "Create planning booking", then "Open
   booking". Tap "Confirm booking": the studio's refusal message shows and the booking stays in
   Planning (this is expected until the confirmation checks exist). Cancel the booking, then reopen
   it to planning. The Shoot Tracker shows the same stage.
8. **The cache is cleared after sign-out.** Sign out, then sign in as the client. No enquiry,
   booking or contact from the studio appears, even for a moment. Sign in as staff again: the lists
   load afresh.
9. **Known limit, not a fault.** Turn on aeroplane mode, then turn it off. The app does not refresh
   by itself; it refreshes when you leave it and come back.

Record the results in `test_reports/2026-11-18-enquiries-bookings-contacts.md`. The step-1 report
also has a check for a damaged saved sign-in (`test_reports/2026-11-15-app-foundation.md`).

## Tests

```bash
cd backend && TEST_MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=phase3' pytest -q
BROWSER_MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=phase3' \
  APP_TEST_PYTHON=backend/.venv/bin/python pnpm e2e:mobile
```

The e2e web export is built by `apps/mobile/e2e/build.js`, which blanks `EXPO_PUBLIC_API_URL` and
`EXPO_PUBLIC_WEB_URL` so a developer's `apps/mobile/.env` is never baked in; the tests always use
the same-origin proxy.
