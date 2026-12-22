# Railway deployment

Run `backend` and `web` in the same Railway project/environment, backed by
MongoDB Atlas or an existing managed MongoDB. Caddy serves the built frontend
and proxies `/api` over private networking. The browser sees one HTTPS origin,
so staff cookies work on a Railway-generated domain without third-party cookies.
Railway terminates public TLS; Caddy listens on the injected `PORT`.

## Service settings

### Preview target prepared on 2026-10-06

Read-only Railway API inspection verified project `triumphant-freedom`
(`5e6a20db-f850-4ca9-9732-7764997cf0c0`), environment `preview`
(`908f025f-ecb8-49ea-ae70-169cd445e986`), web service `studio-suite_v2`
(`0cd586b2-40ff-4f92-9fbc-48633b2686da`) and API service `backend`
(`47a4db1b-5649-4772-b05c-2667251ef6e8`). Web origin:
`https://studio-suitev2-preview.up.railway.app`.

[preview.json](../deploy/railway/preview.json) records the preview dashboard/API
settings. Railway rejected selection of legacy TOML files during the authorized
release: new Config as Code enrolment is deprecated. Equivalent settings were
applied directly to preview through `serviceInstanceUpdate`; the existing TOML
files remain reference copies and are not selected by these services.
Railway's API builder enum is `RAILPACK`; setting `dockerfilePath` to
`web/Dockerfile` makes Railway use Dockerfile detection for the web build.
[Migration guidance](https://docs.railway.com/infrastructure-as-code#migrating-from-config-as-code).

The preview variable templates contain no credentials:
[backend](../deploy/railway/backend.env.example) and
[web](../deploy/railway/web.env.example). Non-secret preview values were applied;
database credentials and live Luma credentials must be set privately in Railway.
The user subsequently configured a MongoDB URI and selected `studio_suite` as
`MONGODB_DB_NAME`. A malformed `OPE$NAI_API_KEY` variable caused Railpack to fail
with `secret OPE not found`; its value was moved privately to `OPENAI_API_KEY`
and the malformed variable removed. Variable names must be valid environment
identifiers. No production variables are copied automatically.

The old web pnpm/`npx serve`/cache-removal command overrides are cleared by the
recorded API settings (empty strings for build/start, an empty array for
pre-deploy; null updates leave old commands intact). Caddy starts through the
Docker image CMD. The backend
root is `/backend`, with explicit start/read-only pre-deploy/readiness settings.
The existing derivative worker is outside this release and remains unchanged.

The application is not established as fully compliant or deployment-ready; see
the [compliance assessment](development/design-system-compliance-audit.md) and
[acceptance goals](../goals/GOALS.md). Select an accepted, verified commit for a
future deployment; production deployment still requires separate authorization.
The authoritative `_ds` reference is retained in Git and excluded from Docker
context. Its prototype services/assets must not become production entry points.

| Setting | backend | web |
| --- | --- | --- |
| Repository | `devcorp-by-techcorp/studio-suite_v2` | same |
| Root Directory | `/backend` | `/` |
| Preview config authority | Dashboard/API settings in `preview.json` | same |
| Builder | Railpack, Python 3.11 | Dockerfile `web/Dockerfile` |
| Health check | `/api/ready` | `/healthz` |
| Public domain | Not needed; keep private | Generate HTTPS domain or attach custom domain |

For legacy enrolled services, config-file paths are relative to the repository, not the service root. Remove
old dashboard build/start/pre-deploy overrides, including the old `npx serve`
command. The web root must include `packages/tokens`, so never set it to `/web`.
The Docker build installs pinned pnpm 10.34.3, builds tokens before Vite, and
copies the bundle into Caddy. Startup does not download npm packages.

## Variables

Generate the web domain first. Set these in Railway; never commit secrets or
overwrite working values by importing the empty environment templates.

| Service | Variable | Value |
| --- | --- | --- |
| backend | `ENVIRONMENT` | `production` |
| backend | `PORT` | `8000` |
| backend | `MONGODB_URI` | Managed MongoDB driver URI; percent-encode credentials |
| backend | `MONGODB_DB_NAME` | Intended production database |
| backend | `AUTH_ALLOWED_ORIGINS` | Exact web HTTPS origin, without a path |
| backend | `CORS_ORIGINS` | Same exact web HTTPS origin |
| backend | `PUBLIC_WEB_ORIGIN` | Same exact web HTTPS origin; needed to issue client invitations from the native app |
| backend | `OPENAI_API_KEY` | Required for Luma; server only |
| backend | `OPENAI_MODEL` | Optional; default `gpt-4.1-mini` |
| web | `PORT` | `8080` |
| web | `API_UPSTREAM` | `http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}` |
| web | `VITE_BACKEND_URL` | Unset/empty for same-origin routing |

Adjust the `backend` reference if the Railway service has another name. The API
uses `python deploy_server.py` to bind one explicit dual-stack socket for IPv4
health checks and IPv6/IPv4 private networking. The bare Uvicorn `--host ::`
startup path accepts IPv6 only and failed Railway health checks even after
MongoDB/schema checks passed. Match the upstream
port to backend `PORT`. Private DNS resolves at runtime, not during image build.
`API_UPSTREAM` is required to start Caddy and must not contain credentials.
Never put private DNS names or secrets in VITE variables: those reach browsers.

Optional backend settings: `AUTH_SESSION_SECONDS` (default 28800), and all three
of `RESEND_API_KEY`, `BOOKING_NOTIFICATION_EMAIL`, `BOOKING_FROM_EMAIL` to enable
alerts with a verified sender. Enquiries persist even without email. Leave
`CORS_ORIGIN_REGEX` unset. Client authentication and enquiry invitations are implemented.
Private document storage has an opt-in R2 adapter: leave
`DOCUMENT_STORAGE_BACKEND=disabled` until its private bucket and credentials are
configured. Local storage is rejected in production mode. Client recovery is
an unregistered candidate and is outside this launch.
Client invitation writes require a transaction-capable MongoDB replica set
(or Atlas cluster); standalone MongoDB is unsupported. Configure Atlas network access for the backend's actual egress
addresses, application read/write/index permissions, and production backups.

## Updating backend dependencies

Edit direct dependencies in `backend/requirements.in` (production) or
`backend/requirements-dev.in` (development and CI). The two `.txt` files are generated lock
files with hashes; never edit them by hand. Regenerate both from `backend/`, production first:

```bash
uv pip compile --universal --python-version 3.11 --generate-hashes requirements.in -o requirements.txt
uv pip compile --universal --python-version 3.11 --generate-hashes -c requirements.txt requirements-dev.in -o requirements-dev.txt
```

`--universal` keeps platform-specific packages, such as `colorama` on Windows, in the lock with
environment markers. uv keeps the versions already locked; add `--upgrade` to the first command,
or `--upgrade-package NAME`, to move them. Railway and CI install with plain
`pip install -r`, which checks the hashes. CI also runs `pip-audit` on `requirements.txt`.

## Launch

1. Configure both services. Preview still needs `ENVIRONMENT=production` for
   Secure cookies and HTTPS origin validation. Select an isolated preview
   MongoDB database; never use a production database for destructive tests.
   In a trusted backend operator shell, run `python initialize_database.py --check`.
   If provisioning is needed, review the default read-only plan and explicitly
   run `--apply` under the database operator's authorization. Automatic backend
   deployment runs only the read-only `--check` gate, verifying required
   collections/indexes without provisioning or deleting data. Separately verify
   Atlas/replica-set topology; this read-only schema check does not test transactions.
2. Deploy backend. `/api/ready` returns 503 until
   MongoDB answers, preventing a disconnected new deployment from passing the
   release check. `/api/health` remains process liveness. Readiness tests DB
   connectivity only, not index permissions or provider availability.
3. Deploy web and check both `/healthz` and `/api/ready` through its public domain.
   Web liveness is deliberately independent of backend deployment order.
4. In an interactive backend operator shell, or a trusted local backend Python
   environment configured for the intended production database, provision staff:

   ```bash
   python staff.py provision staff@example.com --name "Studio Staff"
   ```

   Use the hidden password prompt, never command arguments. See the
   [staff recovery guide](studio-authentication.md) for reset and disable actions.
5. Sign in at `/studio`, reload `/studio/home`, open the inbox, and sign out.
   Confirm `__Host-studio_session` is HttpOnly, Secure and SameSite=Lax; verify
   protected API requests return 401 after logout.
6. Issue an invitation for an isolated test enquiry, accept it as a test client,
   reload the client enquiry page, verify cross-account denial and client logout.
   Use a trusted manual channel; issuing an invitation sends no email.
7. Submit a labelled test enquiry and confirm persistence in the staff inbox,
   optional email delivery and Luma's live provider response. Enquiries remain
   pending studio confirmation and must not be presented as confirmed bookings.

```bash
curl --fail https://YOUR-WEB-DOMAIN/healthz
curl --fail https://YOUR-WEB-DOMAIN/api/ready
curl --fail https://YOUR-WEB-DOMAIN/studio
```

The readiness response must be 200 with `{"ok":true}`. A successful SPA page
alone does not prove authentication or database readiness.

## Proxy trust

Requests reach the API through two proxies: Railway's edge, then Caddy in the web service. Rate
limits (enquiries, Luma chat, staff and client sign-in, recovery) use the address the API sees, so
until both variables below are set, visitors share a limit. Setting them needs the owner's approval.

| Service | Variable | Format | Lists | When unset |
| --- | --- | --- | --- | --- |
| web | `TRUSTED_PROXY_RANGES` | space-separated | Railway edge, as Caddy sees it | loopback only |
| backend | `FORWARDED_ALLOW_IPS` | comma-separated | Railway edge **and** web service | loopback only |

The backend needs both ranges. Caddy appends the edge's address to `X-Forwarded-For`, and Uvicorn
reads that header from right to left, taking the first address it doesn't trust as the visitor. It
reads the header at all only when the connection comes from a listed address.

Entries are IP addresses or CIDR networks. `python deploy_server.py` refuses to start on `*`, a `/0`
network or a malformed entry, including a network with host bits set such as `10.0.0.5/8`. It also
trusts each IPv4 entry in its `::ffff:` form, which is how its dual-stack socket reports IPv4 peers.
The bare `uvicorn` command does neither. Caddy accepts broad networks, so check the web value by eye.

Any sender inside a listed backend range can choose the address it is limited by. List the narrowest
ranges that cover the two proxies, and keep the backend without a public domain.

### Measure the ranges

**Railway's edge range: to be measured. Web service range: to be measured.** Use a non-production
deployment. Never guess a range or copy one from an example.

The backend's access log starts each line with the address it resolved. Send this through the web
domain, from at least two networks and again after a redeploy, and find it in the backend logs:

```bash
curl "https://YOUR-WEB-DOMAIN/api/health?measure=1"
```

1. With both variables unset, the logged address is the web service's.
2. Set `FORWARDED_ALLOW_IPS` to the web service's range only and leave `TRUSTED_PROXY_RANGES` unset.
   The logged address is now Railway's edge.

A few observed addresses don't prove how wide a range is. Confirm both ranges with Railway before
relying on them. Write an address logged as `::ffff:a.b.c.d` as `a.b.c.d`.

### Test with two visitors

Set `TRUSTED_PROXY_RANGES` to the edge range and `FORWARDED_ALLOW_IPS` to both ranges, and redeploy
both services. The log line above should now show your own public address. The API allows each
address six enquiries a minute. These requests save real enquiries, and send alerts if email is
configured, so run them only against a test database.

```bash
enquire() {  # prints the status; extra arguments go to curl
  curl -s -o /dev/null -w '%{http_code}\n' "https://YOUR-WEB-DOMAIN/api/bookings" \
    -H 'Content-Type: application/json' "$@" -d '{"name":"Proxy test",
    "email":"test@example.com","event_type":"Other","preferred_date":"YYYY-MM-DD",
    "collection":"undecided","consent":true,"request_id":"'"$(uuidgen)"'"}'
}
```

Replace `YYYY-MM-DD` with a future date, then, all within one minute:

1. On the first network, run `enquire` seven times. Expect six `201`, then `429`.
2. On the first network, run `enquire -H 'X-Forwarded-For: 6.6.6.6'`. Expect `429`: a forged header
   must not reset the limit.
3. On a second network, run `enquire`. Expect `201`.

If any result differs, unset both variables and investigate. Record the measured ranges and the
results here. Do not log auth bodies, cookies or CSRF headers; Caddy access logging is not enabled.

For deliberately separate public API/web hosts, follow the same-site custom
domain rules in the authentication guide and rebuild with the public
`VITE_BACKEND_URL` Docker build argument. The default needs no public API domain.

## Authorization header

The backend fails closed on any request that carries both a session cookie and an `Authorization`
header, and refuses it. A proxy or HTTP Basic auth that adds `Authorization` in front of the web
portals would therefore sign every cookie user out. Do not put HTTP Basic auth in front of the app.

## Browser protections and request size

Caddy sends HSTS, `X-Frame-Options: DENY` and a Content-Security-Policy on every response. The
policy's `connect-src 'self'` assumes the API is on the web origin (`VITE_BACKEND_URL` empty, the
default here); a separate API host would need adding to it. Request bodies over 11 MB (11,000,000
bytes) get a 413.

## Verification and rollback

PR CI retains real-MongoDB backend/browser regressions and adds the production
Docker build and proxy smoke test. This checks SPA deep links, real assets,
missing-asset 404s, API paths/query strings, cookies, Origin/CSRF headers and
upstream 503 propagation against an isolated fake upstream. It does not verify
live Railway TLS, private networking or external providers.

```bash
docker build -f web/Dockerfile -t studio-suite-web:test .
python web/tests/production_server.py --image studio-suite-web:test
```

The Docker smoke runner uses Linux host networking, as in CI. For a local build
without Docker, use pinned pnpm and Caddy 2.10.2:

```bash
pnpm install --frozen-lockfile
pnpm build
CADDY_BINARY=/path/to/caddy python web/tests/production_server.py
```

Record the deployed commit and variable configuration. If rollout fails,
redeploy the last known good Railway deployment and restore changed origins or
upstream variables. These changes add no data migration; keep database data
intact. If returning to the old static-only web service, roll web/backend back
as a compatible pair, then repeat readiness and sign-in checks. Deploy checks
are not continuous monitoring: monitor public `/api/ready` and provider errors.

Documentation checked through Context7:
[Railway monorepos](https://docs.railway.com/deployments/monorepo),
[Dockerfiles](https://docs.railway.com/builds/dockerfiles), and
[Caddy SPA routing](https://caddyserver.com/docs/caddyfile/patterns#single-page-apps-spas).
