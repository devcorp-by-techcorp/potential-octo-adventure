# Changelog

Notable changes to Studio Suite, in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
format. Nothing has been released yet.

## [Unreleased]

### Added

- Public enquiry form on the website.
- Studio web portal: a shared enquiry inbox with private notes, planning bookings created from
  enquiries, and a contacts directory. A booking cannot yet be marked confirmed.
- Client invitations, giving a client access to their own enquiry.
- App (web, iOS and Android code): sign-in for staff and clients against the real backend,
  sessions that survive a restart, and screens restricted by role. The iOS and Android builds
  have not yet been tested on a device, and the public, studio and client screens still show
  sample data.
- Bookings API: page through bookings by last update or by scheduled date.
- Releases are drafted only from a signed version tag that passes every check. See
  [releasing](docs/releasing.md).

### Changed

- The API can issue client invitations for app sign-ins once `PUBLIC_WEB_ORIGIN` is set. The app
  has no screen for this yet.
- The web server refuses request bodies over 11 MB.
- Backend packages are installed from a lock file with hashes.
- GitHub Actions and the web image's base images are pinned to exact versions, and Dependabot
  proposes updates each week.

### Fixed

- An API request to issue a client invitation with an app sign-in no longer saves the invitation
  and then fails.
- Removed a "Revoke this accepted access" button that did not work. Revoke access from the
  "Client enquiry access" panel on the same page.
- Website controls that were too small to tap reliably now have a tap area of at least 44 × 44
  pixels: the studio name in the header, the enquiry form's consent checkbox, two buttons in the
  Luma chat, and the text links on the sign-in and invitation pages.

### Security

- Upgraded backend packages with known vulnerabilities.
- Upgraded React Router, Vite and two app build tools with known vulnerabilities. CI now fails on
  a critical JavaScript advisory.
- Sign-in limits now count each visitor and account together, and a successful sign-in no
  longer uses up the limit.
- Addresses in one IPv6 network now count as one visitor for rate limits.
- New `TRUSTED_PROXY_RANGES` and `FORWARDED_ALLOW_IPS` settings let rate limits apply to each
  visitor's own address behind the proxies. See [deployment](docs/deployment.md#proxy-trust).
- The web server sends HSTS, anti-framing and Content-Security-Policy headers.
- The public database health check now returns only whether the database is reachable, with no
  configuration details or error messages.
