"""Shared web acceptance matrix — the authoritative viewport checkpoints, the
continuous-range samples, and one browser launcher for every suite.

DS-05 / C3-A. The sixteen checkpoints are not written down twice: they are
parsed from the authoritative source document at import time and compared
against the tuples the suites use, so the harness and the source cannot drift
apart in either direction. The source file's bytes are separately pinned in
docs/development/design-system-source-manifest.json and checked in CI by
scripts/audit-design-source.py; this module checks the *meaning* instead.

Ported from the owner's retired studio-suite_v2 repository (commit dae84c8).
The launcher and the tap-target measurement were changed here.

The source also binds the continuous-range obligation: "every size, orientation,
and geometry combination between the listed points must also render without
dead-zones". SAMPLES and EDGES serve that; the checkpoints alone do not.
"""

import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MATRIX_SOURCE = ROOT / "_ds/uploads/Studio-Suite_Universal-Responsive-Viewport-Matrix.md"

# Rows 11 and 12 are "1152 x (any)". The source permits a fixed height for
# testing: "if fixed height is needed for test, use 900 px". 900 is landscape at
# this width, so portrait uses 1440 to keep row 11 genuinely portrait.
NAV_FIT_PORTRAIT_HEIGHT = 1440
NAV_FIT_LANDSCAPE_HEIGHT = 900

# The sixteen mandatory web checkpoints, in source row order.
CHECKPOINTS = [
    (375, 812), (812, 375),
    (390, 844), (844, 390),
    (428, 926), (926, 428),
    (744, 1133), (1133, 744),
    (834, 1194), (1194, 834),
    (1152, NAV_FIT_PORTRAIT_HEIGHT), (1152, NAV_FIT_LANDSCAPE_HEIGHT),
    (1280, 700),
    (1440, 900),
    (1920, 1080),
    (2560, 1080),
]

# The small-end gate: "375 px portrait must pass unconditionally."
SMALL_END_GATE = (375, 812)

# Continuous-range sampling across the full 375-2560 width obligation.
SAMPLES = [(width, 700 if width > 700 else 900) for width in range(375, 2561, 80)]

# Breakpoint edges either side of the compact/rail and nav-fit transitions.
EDGES = [(width, height) for width in (767, 768, 1151, 1152, 1153)
         for height in (375, 900)]

_ROW = re.compile(
    r"^\|\s*(\d+)\s*\|([^|]*)\|\s*(\d+)\s*[x\u00d7]\s*(\d+|\(any\))\s*\|\s*([^|]*)\|",
)


def source_rows():
    """Parse the sixteen web rows out of section 1 of the authoritative source."""
    text = MATRIX_SOURCE.read_text(encoding="utf-8")
    start = text.index("## 1. Web")
    web_section = text[start:text.index("## 2. Native", start)]
    rows = []
    for line in web_section.splitlines():
        match = _ROW.match(line.strip())
        if not match:
            continue
        number, label, width, height, orientation = match.groups()
        rows.append({
            "row": int(number),
            "label": label.strip(),
            "width": int(width),
            "height": None if height == "(any)" else int(height),
            "orientation": orientation.strip(),
        })
    return rows


def _resolved_checkpoints():
    """The source rows with the documented fixed heights substituted in."""
    resolved = []
    for row in source_rows():
        height = row["height"]
        if height is None:
            height = (NAV_FIT_LANDSCAPE_HEIGHT if row["orientation"].lower().startswith("l")
                      else NAV_FIT_PORTRAIT_HEIGHT)
        resolved.append((row["width"], height))
    return resolved


def verify_against_source():
    """Fail loudly if the harness and the source document disagree.

    Called at import. A change to either side must be reconciled deliberately:
    the matrix is an acceptance gate, so silent divergence would make every
    later pass meaningless.
    """
    rows = source_rows()
    assert len(rows) == 16, (
        f"{MATRIX_SOURCE.name} section 1 yielded {len(rows)} web rows, expected 16. "
        "Reconcile CHECKPOINTS with the source before running the matrix.")
    assert [r["row"] for r in rows] == list(range(1, 17)), (
        f"source rows are not numbered 1-16: {[r['row'] for r in rows]}")
    expected = _resolved_checkpoints()
    assert CHECKPOINTS == expected, (
        "CHECKPOINTS no longer match the authoritative source.\n"
        f"  source: {expected}\n"
        f"  code:   {CHECKPOINTS}")
    assert SMALL_END_GATE == expected[0], (
        f"row 1 is the small-end gate; source says {expected[0]}, code says {SMALL_END_GATE}")


def chromium_executable():
    """A system Chromium if there is one, or None for Playwright's own download.

    Playwright's own build is the one its version supports, so no other location is guessed.
    Set CHROMIUM_EXECUTABLE to use a different binary.
    """
    override = os.getenv("CHROMIUM_EXECUTABLE")
    if override:
        return override
    system = Path("/usr/bin/chromium")
    return str(system) if system.exists() else None


def launch_chromium(playwright, **kwargs):
    """Launch Chromium the same way for every suite that uses this module."""
    kwargs.setdefault("headless", True)
    return playwright.chromium.launch(executable_path=chromium_executable(), **kwargs)


# --- Shared browser-side measurement -----------------------------------------

# The tap target of every visible control inside `scope`. A control passes on its own box or on
# its visible label's box, never on the width of one and the height of the other:
#
#   1. A label is part of the target, so a field inside a tall label passes.
#   2. A label may only enlarge a target. An sr-only label is ignored.
#   3. Text that wraps has one box per line. Only the largest is counted, because the lines
#      together are not one 44 px area.
#   4. Disabled controls count too: they are the same size once they are enabled.
EFFECTIVE_TARGET_JS = """scope => {
  const root = document.querySelector(scope);
  if (!root) return null;
  const short = box => Math.min(box.w, box.h);
  const largest = el => [...el.getClientRects()]
    .map(r => ({w: r.width, h: r.height}))
    .reduce((best, box) => short(box) > short(best) ? box : best, {w: 0, h: 0});
  const hidden = el => {
    const style = getComputedStyle(el);
    const box = largest(el);
    return style.visibility === 'hidden'
        || style.clip === 'rect(0px, 0px, 0px, 0px)'
        || (box.w <= 1 && box.h <= 1);
  };
  const round = box => [Math.round(box.w * 10) / 10, Math.round(box.h * 10) / 10];
  return [...root.querySelectorAll('a[href], button, input, select, textarea, [role="button"]')]
    .filter(el => el.getClientRects().length)
    .map(el => {
      const own = largest(el);
      const label = el.labels && [...el.labels].find(item => !hidden(item));
      const labelBox = label ? largest(label) : null;
      const eff = labelBox && short(labelBox) > short(own) ? labelBox : own;
      const id = `<${el.tagName.toLowerCase()}`
        + (el.getAttribute('type') ? ' type=' + el.getAttribute('type') : '')
        + (el.getAttribute('name') ? ' name=' + el.getAttribute('name') : '') + '>'
        + (el.className.toString() ? '.' + el.className.toString().split(' ')[0] : '')
        + ` "${(el.getAttribute('aria-label') || el.textContent).trim().slice(0, 40)}"`;
      return {id, own: round(own), eff: round(eff), labelled: eff !== own};
    });
}"""

# Whether the area measured above really receives the tap. Returns the problems found: a corner
# of the target that something else covers, or another control in the same scope that overlaps it.
HIT_AREA_JS = """([selector, scope]) => {
  const el = document.querySelector(selector);
  if (!el) return ['not found'];
  el.scrollIntoView({block: 'center', behavior: 'instant'});
  const r = el.getBoundingClientRect();
  const problems = [];
  for (const [x, y] of [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2],
                        [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2]]) {
    const top = document.elementFromPoint(x, y);
    if (!top || !el.contains(top)) {
      problems.push(`corner ${Math.round(x)},${Math.round(y)} belongs to `
        + (top ? `${top.tagName} ${top.className}` : 'nothing'));
    }
  }
  const controls = 'a[href], button, input, select, textarea, [role="button"]';
  for (const other of document.querySelector(scope).querySelectorAll(controls)) {
    if (el.contains(other) || other.contains(el)) continue;
    for (const o of other.getClientRects()) {
      if (o.left < r.right && o.right > r.left && o.top < r.bottom && o.bottom > r.top) {
        problems.push(`overlaps ${other.tagName} ${other.className}`);
      }
    }
  }
  return problems;
}"""

# 43.9 rather than 44, matching the convention already in portal_shell.py so the
# public and portal scans agree on the same boundary.
TAP_TARGET_MIN = 43.9

# Lights-out dark is permitted only inside the gallery viewer.
NON_GALLERY_DARK_JS = """() =>
  [...document.querySelectorAll('[data-theme="dark"]')]
    .filter(el => !el.closest('.photo-dialog') && !el.matches('.photo-dialog'))
    .map(el => el.className.toString().slice(0, 60))"""


verify_against_source()
