# Public surface matrix and tap targets

Run on **23 December 2026 (UTC)**, against the production build with Chromium 1208 (Playwright
1.58.0) in the cloud container.

`web/tests/public_matrix.py` is new here. It opens the 15 public and sign-in surfaces listed in
`web/tests/surface_registry.py` at each of the sixteen viewport checkpoints. It checks what each
page shows, sideways scrolling, theme, and that every control has a tap area of at least
44 × 44 px. It then checks 38 more sizes between the checkpoints for sideways scrolling.

The three test files came from the owner's retired studio-suite_v2 repository (commit `dae84c8`)
and were changed for this one. No result from that repository's report is repeated here.

**Not covered:** iOS and Android, browsers other than Chromium, loading and conflict states, and
form or chat error messages. The API is answered by fixtures, so this says nothing about the
server.

## Tap targets

Before the fix, the older check failed on exactly the three known controls. The stricter check
then found three more. All are fixed.

| Control | Before (px) | After (px) | What moved |
| --- | --- | --- | --- |
| Studio name in the header | 28 high | 44 high | Nothing |
| Consent checkbox: its clickable label | 16.8 high, 33.6 on phones | 48.8 high, 65.6 on phones | Nothing |
| "Review and send an enquiry" in the chat | 42.5 high | 44 high | Its top edge, by 1.5 px |
| Send button in the chat | 42 × 42 | 44 × 44 | The message box is 2 px narrower |
| Email link on both sign-in pages | 28 high | 52 high | Nothing |
| "Client sign-in" on the invitation page | 21 high | 45 high | Nothing |

"What moved" compares every element's position before and after, at all sixteen checkpoints.
A separate check confirms that the corners of each fixed control receive the tap and that no
other control overlaps it. For consent, it taps the label's edges and sees the box change.

## Results

| Check | Result |
| --- | --- |
| `public_matrix.py`, before the fix | Failed: 125 of 1,171 rows, all tap targets, on the six controls above |
| `public_matrix.py`, after the fix | Passed: 1,171 rows over 15 surfaces, 51 s |
| `portal_shell.py` | Passed: 753 rows plus navigation checks |
| `gallery_theme.py` | Passed |
| `run_browser.py` | Passed: all 14 suites |
| `pnpm build`, `pnpm lint:web` | Passed |
| Design, token, hero, marketing and design-source checks | Passed |
| `ruff` on the backend and on the three new files | Passed |

Each kind of check was also shown to fail, by breaking the page or its API replies in 22 ways.
All 22 were caught.

## The wide header has no section links, by design

At 1152 px and wider, the header has no links to Portfolio, Experience, Investment or Print
collection. The older project's report called this a defect. It is intended: it matches the header
in `_ds/StudioSuite-Mobile.dc.html`. The matrix expects the menu button only below 1152 px, and
checks the four links there.
