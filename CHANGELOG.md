# Changelog

Notable changes to Studio Suite, in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
format. Nothing has been released yet.

## [Unreleased]

### Added

- Public enquiry form on the website.
- Public Illuminate Kids page on the website, with an enquiry form for schools, centres and clubs.
  Its enquiries reach the studio inbox marked `Illuminate Kids`.
- Illuminate Kids has its own Luma assistant on the website, separate from the studio's.
- Luma no longer discusses prices. Its instructions contain none, and a reply that mentions money
  is rejected before the visitor sees it. The Kids assistant also never says whether a school or
  club earns anything from photo day.
- Asked to photoshop or change a photo, the studio's Luma describes how people are photographed and
  never says what is not done to a photo.
- Luma tries again when the AI provider sends an unusable reply, then gives a standard answer,
  instead of telling the visitor it is unavailable.
- The studio's contact address is `enquiries@illuminatestudios.com.au` on the website, in Luma's
  answers and in the app.
- Luma in the app is the real assistant for visitors, clients and Illuminate Kids, in place of set
  replies. It can open the enquiry form with what the person has already said.
- The app's Illuminate Kids enquiry form now sends the enquiry to the studio. Before, it thanked the
  sender but kept the details on their device.
- Luma greets signed-in clients by first name and visitors by the time of day. The app no longer
  greets every client as a fictional couple.
- The app's client home, profile and inbox show the client's own bookings, enquiries and messages
  with the studio, in place of sample ones. A planned date is marked as not confirmed. The sample
  document signing in the inbox is gone.
- The app's pre-shoot questionnaire reaches the studio, as a message in the client's conversation.
  Before, it said it had been sent but kept the answers on the device.
- The app's client Documents screen lists the files the studio has shared and downloads them, in
  place of sample ones.
- Luma's replies appear as they are written, on the website and in the app. Each sentence is checked
  before it is sent.
- The chats no longer mention AI or OpenAI. Luma does not bring it up, and never claims to be a
  person: asked directly, it says it is the studio's digital assistant.
- Studio web portal: a shared enquiry inbox with private notes, planning bookings created from
  enquiries, and a contacts directory. A booking cannot yet be marked confirmed.
- Client invitations, giving a client access to their own enquiry.
- App (web, iOS and Android code): sign-in for staff and clients against the real backend,
  sessions that survive a restart, and screens restricted by role. The iOS and Android builds
  have not yet been tested on a device.
- App screens on real data: the public enquiry form, Inquiries, Bookings, Shoot Tracker, Contacts
  and Dashboard. Their Illuminate Kids panels, and the remaining public, studio and client screens,
  still show sample data.
- Bookings API: page through bookings by last update or by scheduled date.
- Releases are drafted only from a signed version tag that passes every check. See
  [releasing](docs/releasing.md).

### Changed

- The API can issue client invitations for app sign-ins once `PUBLIC_WEB_ORIGIN` is set. The app
  has no screen for this yet.
- The web server refuses request bodies over 11 MB.
- Backend packages are installed from a lock file with hashes.
- GitHub Actions, the web image's base images and the MongoDB test image are pinned to exact
  versions. Dependabot proposes updates each week, except for the MongoDB image.

### Fixed

- An API request to issue a client invitation with an app sign-in no longer saves the invitation
  and then fails.
- Removed a "Revoke this accepted access" button that did not work. Revoke access from the
  "Client enquiry access" panel on the same page.
- A save that keeps failing in the database is no longer retried for up to two minutes. After ten
  seconds the server starts no new attempt and asks the user to try again.
- Website controls that were too small to tap reliably now have a tap area of at least 44 × 44
  pixels: the studio name in the header, the enquiry form's consent checkbox, two buttons in the
  Luma chat, the text links on the sign-in and invitation pages, and the email links in the enquiry
  form's and chat's error messages.
- On short screens the Luma chat now scrolls, so the notice below it can be reached.

### Security

- Upgraded backend packages with known vulnerabilities.
- Upgraded React Router, Vite, nanoid and two app build tools with known vulnerabilities. A separate
  CI job now fails on any known vulnerability in the backend's packages and on a critical one in the
  JavaScript packages.
- Sign-in limits now count each visitor and account together, and a successful sign-in no
  longer uses up the limit.
- Addresses in one IPv6 network now count as one visitor for rate limits.
- New `TRUSTED_PROXY_RANGES` and `FORWARDED_ALLOW_IPS` settings let rate limits apply to each
  visitor's own address behind the proxies. See [deployment](docs/deployment.md#proxy-trust).
- The web server sends HSTS, anti-framing and Content-Security-Policy headers.
- The public database health check now returns only whether the database is reachable, with no
  configuration details or error messages.
