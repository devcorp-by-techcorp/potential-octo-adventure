# @illuminate/mobile

Studio Suite **mobile app** — Expo (React Native) with **Expo Router**. Mobile-first,
built to the Universal Responsive Design Requirement: every screen adapts continuously
across handset ↔ tablet and both orientations from **measured runtime geometry**.

## Run

```bash
pnpm install         # from repo root (workspace)
pnpm mobile          # or: pnpm -F @illuminate/mobile start
```

Press `i` / `a` for iOS / Android, or scan the QR with Expo Go.
`pnpm typecheck:mobile` for TypeScript.

> Orientation is intentionally **unlocked** (`app.json → orientation: "default"`,
> `ios.requireFullScreen: false`, `android.resizeableActivity: true`). A locked
> orientation would make the responsive requirement unsatisfiable by construction.

## Directory structure (Expo Router)

```
apps/mobile/
├── app.json                Expo config — orientation unlocked, expo-router plugin, typed routes
├── babel.config.js         babel-preset-expo (bundles the router plugin)
├── metro.config.js         monorepo-aware resolver (watches @is/tokens)
├── tsconfig.json           strict + path aliases (~/*  →  src/*)
├── expo-env.d.ts           typed-routes reference
├── app/                    ← FILE-BASED ROUTES
│   ├── _layout.tsx         root: providers (SafeArea → Theme → Session → Luma) + Stack + fonts
│   ├── index.tsx           persona redirect (public → marketing, client/admin → portal)
│   ├── marketing.tsx       PUBLIC landing — hero, Selected Frames reel, process, collections, prints
│   ├── sign-in.tsx         split-screen auth, role toggle
│   ├── +not-found.tsx
│   ├── (client)/           CLIENT PORTAL group
│   │   ├── _layout.tsx     AppShell — adaptive nav (bottom tabs ↔ side rail)
│   │   ├── home.tsx        real bookings and enquiries: date, phase, quick access
│   │   ├── gallery.tsx     lights-out proof grid, selections folder, frame viewer
│   │   ├── inbox.tsx       messages with the studio, per enquiry (two-pane ≥ 900pt)
│   │   ├── documents.tsx   filed contracts, releases, schedules
│   │   ├── prints.tsx      print collection wall + fine-art sizes (lights-out)
│   │   ├── intake.tsx      pre-shoot questionnaire (shared IntakeScreen)
│   │   └── profile.tsx     identity, real booking facts, links to inbox/documents
│   └── (admin)/            STUDIO ADMIN group
│       ├── _layout.tsx      AppShell — admin nav, wrapped in FinanceProvider
│       ├── dashboard.tsx    real counts, upcoming shoots, phase lane
│       ├── bookings.tsx     master/detail (two-pane wide · bottom-sheet compact)
│       ├── inquiries.tsx    list, search, triage, planning booking
│       ├── tracker.tsx      bookings by phase, driven by booking state
│       ├── contacts.tsx     invited clients, their access and revoke
│       ├── documents.tsx    filed documents + template library
│       ├── finance.tsx      Overview · Invoices · Expenses · GST & BAS · Reports · Accounts
│       └── content.tsx      site content blocks
└── src/
    ├── theme/              ThemeProvider + useTokens (binds @is/tokens to RN)
    ├── state/session.tsx   auth + role context
    ├── api/                the API client and one typed module per backend area (studio/, publicEnquiry)
    ├── query/              TanStack Query: keys rooted at the signed-in identity, one invalidation map
    ├── state/records.tsx   seeded bookings and contacts, for Finance and Documents only
    ├── state/portal.tsx    sample gallery selections
    ├── state/finance.tsx   bookkeeping settings, expense register, audit trail
    ├── hooks/useResponsive.ts   the Mechanism-Law geometry hook (useWindowDimensions)
    ├── data/seed.ts        mock data mirroring apps/web data.jsx
    ├── data/finance.ts     AU bookkeeping engine — GST/BAS, P&L, super, depreciation, ledger
    └── components/         Icon · ui (Button/Card/Badge/…) · AppShell · Luma · IntakeScreen ·
                            BookingDetail · finance/ (register, audit trail, BAS, reports, accounts)
```

## Enquiries and the directory

- **Begin an enquiry** (`src/components/EnquirySheet.tsx`, opened from the marketing header,
  hero, each collection card and the footer): date and session → details → reference. It sends
  a tentative request to the backend; no date is reserved or held and no pricing is shown.
- **Inquiries** (`app/(admin)/inquiries.tsx`): the backend's triage status (new, in review,
  archived), a private note, search and bulk triage. Staff can create one planning booking from an
  enquiry. The six-state machine in `src/data/enquiry.ts` is used only by Illuminate Kids.
- **Confirming a booking** sends the real request, which the backend refuses for now. The app shows
  its message and the booking stays in Planning.
- **Contacts** (`app/(admin)/contacts.tsx`): the clients who accepted an invitation, their enquiries
  and access, with "Revoke access". Partners are added in Finance → Suppliers.

## Illuminate Kids

The children's photography branch (early childhood centres, kinders, schools, sports
clubs, performing arts) has its own surfaces and its own look, reachable from the main
marketing page (header tag and a section below Collections).

```
app/kids/                    PUBLIC + PORTALS — Kids visual kit (cream, ink borders, green/gold)
├── index.tsx                landing · organisation enquiry sheet · Luma chat (no prompt buttons)
├── register.tsx             parent registration: code → children + consent → account
└── org.tsx                  organisation dashboard: Overview · Groups · Shoot tracker · Inbox · Docs
app/(admin)/illuminate-kids.tsx   STUDIO Kids workspace — studio design system:
                             Dashboard · Bookings · Shoot Tracker · Inquiries · Organisations · Finance
src/data/kids.ts             records, seeds, consent tiers, enquiry state machine, registration logic
src/state/kids.tsx           one shared store for all four surfaces
src/components/kids/parts.tsx   Kids UI kit
src/components/KidsOverview.tsx Kids summaries on the main Dashboard / Bookings / Inquiries / Tracker
```

Rules the code enforces:

- **Consent first.** Five options per child, all off by default. A child with none is
  flagged as excluded from all photos. The sibling option appears only once children
  are sibling-linked.
- **Names stay private until registration.** The organisation lists student names; the
  studio workspace resolves a name and unique number only for registered children and
  shows a count for everyone else.
- **One organisation at a time.** Name matching across groups and sibling linking never
  leave the organisation the linking code belongs to, and nothing is linked without the
  parent ticking it.
- **Permanent unique number** (`IK-NNNNNN`) per child, shown on the parent account, the
  organisation roster and the studio workspace.
- **Tentative enquiries.** The enquiry form sends a real enquiry (`src/api/kidsEnquiry.ts`), which
  staff see in the main Inquiries list. The Kids workspace still shows sample enquiries; there
  the studio moves a request only through allowed transitions, each appended to an audit trail. No pricing, holds
  or reply-time promises on public Kids surfaces.
- **Separation.** The main studio pages show Kids operations (company-wide view) but no
  child details and no Kids finance; the Kids workspace shows no studio data, and Kids
  finance never appears in studio Finance.

Demo linking codes: `ILK-7305`, `ILK-2190`, `ILK-4821`.

**Luma.** Visitors, clients and Illuminate Kids talk to the real assistants through
`POST /api/luma/chat`: `src/api/luma.ts` sends one message and reads the streamed reply,
`src/hooks/typeOut.ts` shows it a word at a time, and `src/hooks/useLumaChat.ts` holds the conversation. The server keeps the instructions and checks every reply, so the app holds neither.
When a message fails, the words go back in the box; there is no made-up offline answer. These chats
never show ready-made questions. The staff assistant still uses set replies from `src/data/seed.ts`.

## Tests

`pnpm typecheck` and `pnpm e2e` (from `apps/mobile`). The browser scripts need
Playwright with Chromium available to Node, and a MongoDB replica set: see
[local app development](../../docs/app-local-development.md). `e2e` runs ten suites:

- `harness.js` — the test harness itself: it leaves no backend running and survives failed requests.
- `finance.js` — the bookkeeping engine: cash flow must agree with the double-entry
  ledger's bank account for every period (wages leave the bank net of PAYG withholding).
- `api-client.js`, `session-state.js` and `query.js` — the API client, the session rules, and the
  data layer's keys, refreshes and messages, without a browser.
- `auth.js` — sign-in, sign-out, session expiry, and nothing of one user shown to the next.
- `screens.js` — every screen at five viewport sizes: no runtime errors, no horizontal overflow.
- `kids.js` — the Kids workflows end to end, including the privacy and separation rules.
- `studio.js` — the public "Begin an enquiry" sheet, then that enquiry's triage and planning
  booking, and Contacts.
- `studio-data.js` — Inquiries, Bookings, the Shoot Tracker, Contacts and the Dashboard in depth:
  paging, conflicts, failures and double clicks.

## How responsiveness works (Mechanism Law)

- **`useResponsive()`** is the single source of layout geometry. It reads
  `useWindowDimensions()` — a subscribed, re-rendering source — so width, height,
  and orientation update instantly on rotation and split-view resize. No device-model
  branching; device *class* is only a refinement.
- **Type + spacing** interpolate through `fs()` / `gutter` off the shared
  `@is/tokens` scale (the native analogue of web `clamp()`), never hard-coded.
- **`AppShell`** picks the navigation layout from measured width: **bottom tab bar**
  under 760pt, **side rail** (icon-only < 1000pt, labelled ≥ 1000pt) above. Tablet is a
  distinct two-pane layout (see `bookings.tsx`), not a stretched phone.
- **Safe areas** via `react-native-safe-area-context`; **keyboard** via
  `KeyboardAvoidingView` (Luma, intake). Tap targets ≥ 44pt.
- **Public marketing** (`app/marketing.tsx`) is the first surface an unauthenticated
  visitor lands on: the hero splits to two columns only at ≥900pt landscape, the
  Selected Frames reel is a horizontal rail at every width, and the process /
  collections / print grids reflow by column count from measured width. Luma's opener
  is persona-resolved (public visitor · client · studio) from session state.
- **Lights-out** dark theme is gated to the gallery and print-collection screens
  (`useFocusEffect` sets it on focus, restores light on blur) — mirrors the web
  `darkAllowed` rule, which allows dark for gallery-type viewing only.
- **Client portal surfaces** follow the web portal's module set: Overview, Gallery
  (folder model — a selected frame moves out of All proofs), Inbox, Documents, and
  the Print Collection wall. Home, Profile and Inbox read the backend
  (`src/api/clientPortal.ts`), and the questionnaire is sent as a message in the enquiry's
  conversation. Documents lists the files the studio has shared, with their downloads
  (`src/api/saveFile`: the browser saves the file; a phone opens its share sheet). Gallery and
  Print Collection still show the sample data in `src/state/portal.tsx`. There is no e-signature: the backend has none.

## Finance

`src/data/finance.ts` is the RN port of the web bookkeeping engine
(`apps/web/src/features/finance/finance-core.jsx`) — Australian small-business
rules for FY2025-26: GST at one-eleventh of a GST-inclusive amount, Simpler BAS
(G1/1A/1B) with PAYG withholding and a PAYG instalment estimate, quarterly
periods with statutory lodgment dates, 12% super guarantee, and the $20,000
instant asset write-off with the general small business pool above it. Every
figure is derived; nothing is stored. The three bookkeeping settings — GST
registration, price basis, cash/accrual — are user-selected on the Overview tab
and every calculator branches off them.

The Finance screen carries all six modules the desktop portal has: **Overview**
(KPIs, receivables, settings), **Invoices**, **Expenses**, **GST & BAS**,
**Reports** (P&L, cash flow, super, PAYG, depreciation) and **Accounts**
(general ledger, chart of accounts). Wide-table modules are re-laid as stacked
cards rather than shrunken tables; the period selector (FY · quarters · months)
is a scrolling chip rail.

**Record security.** Editing or deleting a saved expense runs a password
re-entry sequence — once to unlock the workflow, once to finalise the save or
confirm the delete — and every step, including abandoned edits and failed
password attempts, is appended to a hash-chained audit trail with actor, device,
timezone and a field-level before → after diff. `src/state/finance.tsx` exposes
only `append` and `verify`; there is no update or delete path on the log. The
Audit Trail sub-tab re-verifies the whole chain on every view ("chain intact" /
"chain broken"). Demo password: `illuminate`.

> The native log lives in memory for the session. The web build persists to
> `localStorage`; native persistence lands with the backend, since a defensible
> log must ultimately be server-held rather than device-held.

> Interactive counterpart: `StudioSuite-Mobile.dc.html` at the repo root is the live,
> browser-verifiable prototype of exactly these screens and adaptive rules.

## Acceptance gate harness

`StudioSuite-Matrix-Probe.dc.html` (repo root) is the executable form of the
Universal Responsive Viewport Matrix. It loads the prototype in a measured frame and,
for every surface × checkpoint, reports:

- **horizontal overflow** — `scrollWidth` beyond the viewport width,
- **silent clipping** — any element whose content exceeds its box without a scroll affordance,
- **sub-44px tap targets** — every `button` / `input` / `textarea` / `a` rect.

Three modes: *Re-measure grid* (all checkpoints of the selected surface, with live
thumbnails), *Sweep widths* (continuous 275→1366 pt native / 375→2560 px web, 20–25 px
steps — the no-dead-zone proof), and *Run full matrix* (17 surfaces × 19 native or 16 web
checkpoints, pass/fail per surface with offender detail).

Surfaces are addressed by query string on the prototype, so any state is reproducible:
`?role=admin&route=bookings&booking=b2`, `?route=gallery&tab=sel`, `?route=intake&step=2`,
`?route=home&sheet=luma`, `?authed=0` (public marketing), `?authed=0&view=signin`.

Defects the harness caught and that are now fixed (web prototype, mirrored to native where
they applied): bookings master track resolved to its content min-width, overflowing the
column by 16–82 px at 275–1194 pt; booking-detail quick actions rendered unstyled (25 px
tall) because the action row passed a CSS string where a style object was required; Luma
quick-reply chips (34 pt) and intake moment chips (40 pt) were under the 44 pt floor.

Also fixed: unbreakable JetBrains Mono meta strings (profile email, document meta, proof
labels, booking venue) clipped their column by up to 53 px at 275–320 pt — now
`overflow-wrap:anywhere`.

**Gate result: 595/595 clean** — all 17 surfaces × 19 native checkpoints and 17 × 16 web
checkpoints, with no horizontal overflow, no silent clipping, and no sub-44pt tap target.
The two public surfaces added with the marketing screen (*Public · Marketing*,
*Public · Marketing Luma*) measured 19/19 native and 16/16 web on their own grid runs;
the 15 portal/auth surfaces were unchanged at 525/525.

The matrix runs surface-serial / checkpoint-parallel: each checkpoint is its own frame at
its own real geometry, so a surface costs one page load rather than N resize-and-settle
cycles. Keep the harness in a foreground tab — background tabs clamp the timers it steps on.

Not covered by the harness (native-only axes — verify on device): OS font scale at maximum
(matrix rows 20–21), real safe-area insets, and live keyboard avoidance; the harness models
keyboard-raised landscape as 812×250.
