# Public surface matrix and tap targets

Run on **23 December 2026 (UTC)**, against the production build with Chromium 1208 (Playwright
1.58.0) in the cloud container.

`web/tests/public_matrix.py` is new here. It opens the 17 public and sign-in surfaces listed in
`web/tests/surface_registry.py` at each of the sixteen viewport checkpoints. It checks what each
page shows, content too wide for its container, theme, and that every control has a tap area of at
least 44 × 44 px. It then checks 38 more sizes between the checkpoints for content that is too wide.

**Extended later the same day**, after a review found gaps:
- Two surfaces were added, for an error message in the enquiry form and in the chat.
- The landing page cuts off content that is too wide instead of scrolling, so the first version of
  the width check could not fail there. It now also measures the page, dialogs, chat panel and chat
  messages themselves. It found no such fault in the current pages.
- The invitation token each page sends, and the absence of the studio note when content fails to
  load, are now checked.

The three test files came from the owner's retired studio-suite_v2 repository (commit `dae84c8`)
and were changed for this one. No result from that repository's report is repeated here.

**Not covered:** iOS and Android, browsers other than Chromium, and loading and conflict states. The
API is answered by fixtures, so this says nothing about the server.

## Tap targets

Before the fix, the older suite had tap-target failures on exactly three controls. It also had two
`nav-reachable` failures, from checking for section links that the wide header leaves out by design
(see the end of this report). The stricter check then found three more small controls, and the
error-message surfaces another two. All eight are fixed.

| Control | Before (px) | After (px) | What moved |
| --- | --- | --- | --- |
| Studio name in the header | 28 high | 44 high | Nothing |
| Consent checkbox: its clickable label | 16.8 high, 33.6 on phones | 48.8 high, 65.6 on phones | Nothing |
| "Review and send an enquiry" in the chat | 42.5 high | 44 high | Its top edge, by 1.5 px |
| Send button in the chat | 42 × 42 | 44 × 44 | The message box is 2 px narrower |
| Email link on both sign-in pages | 28 high | 44 high | Nothing |
| "Client sign-in" on the invitation page | 21 high | 45 high | Nothing |
| Email link in the enquiry form's error message | 15 high | 47 high | Nothing |
| Email link in the chat's error message | 14 high | 46 high | Nothing |

"What moved" compares every element's position before and after, at all sixteen checkpoints.
The two error-message links were not compared this way: they are inline text, so their padding
doesn't move anything else.
A separate check confirms that the corners of each fixed control receive the tap and that no
other control overlaps it. For consent, it taps the label's edges and sees the box change.

On short screens, a chat error pushed the AI notice at the bottom of the chat out of reach. The chat
panel now scrolls there, and the suite checks that the notice can be reached.

## Results

| Check | Result |
| --- | --- |
| `public_matrix.py`, before the fix | Failed: 125 of 1,171 rows, all tap targets, on the six controls above |
| `public_matrix.py`, after the fix | Passed: 1,171 rows over 15 surfaces, 51 s |
| `public_matrix.py`, extended, before the error-message fixes | Failed: 54 of 1,437 rows, on the two email links, the AI notice and one mistake in the new test, since corrected |
| `public_matrix.py`, extended, after them | Passed: 1,437 rows over 17 surfaces, 70 s |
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
