"""Public and entry surface acceptance matrix against the production build.

portal_shell.py covers the signed-in portal. This suite covers the surfaces in
surface_registry.py that anyone can open: at each of the sixteen checkpoints, what the page
shows, horizontal overflow, theme, and 44 px tap targets that really receive the tap.

The API is a UI-only fixture (surface_registry.py): this verifies pages, not the server.
Nothing is tolerated. A violation fails the run, and so does a surface that can't be opened at
a size where the registry says it is offered.

Ported from the owner's retired studio-suite_v2 repository (commit dae84c8), where a list of
known defects was tolerated and hidden openers were skipped.
"""

import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import urlopen

import surface_registry as sr
from playwright.sync_api import Error, TimeoutError, expect, sync_playwright
from viewport_matrix import (
    CHECKPOINTS,
    EDGES,
    EFFECTIVE_TARGET_JS,
    HIT_AREA_JS,
    NON_GALLERY_DARK_JS,
    SAMPLES,
    TAP_TARGET_MIN,
    launch_chromium,
)

ROOT = Path(__file__).resolve().parents[2]
ARTIFACTS = Path(os.getenv("PUBLIC_MATRIX_ARTIFACTS", ROOT / "work/public-matrix"))
SURFACES = sr.PUBLIC + sr.ENTRY
RANGE = list(dict.fromkeys(SAMPLES + EDGES))
OVERFLOW_JS = "document.documentElement.scrollWidth - innerWidth"
IMAGE = ('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">'
         '<rect width="600" height="800" fill="#777"/></svg>')


class Fixture:
    """Answers the current surface's API calls and remembers which were made."""

    def __init__(self):
        self.replies = {}
        self.calls = set()

    def expect(self, replies):
        self.replies = replies
        self.calls = set()

    def handle(self, route):
        path = urlparse(route.request.url).path
        self.calls.add(path)
        status, body = self.replies.get(path, (501, {"detail": "No fixture for this call."}))
        route.fulfill(status=status, json=body)


class Matrix:
    def __init__(self, page):
        self.page = page
        self.rows = []
        self.failures = []

    def check(self, name, surface_id, width, height, problems):
        """Record one row. Any problem fails the run, after the other rows are measured."""
        row = {"check": name, "surface": surface_id, "width": width, "height": height,
               "result": "fail" if problems else "pass"}
        self.rows.append(row)
        if problems:
            self.failures.append({**row, "problems": problems})
            shot = ARTIFACTS / f"failure-{surface_id}-{name}.png"
            if not shot.exists():
                self.page.screenshot(path=str(shot))


def locate(page, how, name):
    if how == "text":
        return page.get_by_text(name, exact=True)
    if how == "label":
        return page.get_by_label(name, exact=True)
    return page.get_by_role(how, name=name, exact=True) if name else page.get_by_role(how)


def attempt(check):
    """The first line of a failed expectation, or None."""
    try:
        check()
    except (AssertionError, Error) as failure:
        return str(failure).strip().splitlines()[0]
    return None


def visit(page, fixture, base, surface):
    """Load a surface and wait for its last API reply, so that no check runs before the page
    has dealt with a failed request.

    This replaces a wait for network idle, which costs half a second a page. (The older suite's
    note that the not-found page never reaches network idle was wrong: it does.)
    """
    fixture.expect(surface["api"])
    if "#" in surface["route"]:
        # Only the fragment may differ from the last page, which would not load the page again.
        page.goto("about:blank")
    if not surface["api"]:
        page.goto(base + surface["route"])
        return
    last = list(surface["api"])[-1]
    try:
        with page.expect_response(lambda reply: urlparse(reply.url).path == last, timeout=5000):
            page.goto(base + surface["route"])
    except TimeoutError:
        return  # content_problems reports the call that was never made.
    page.evaluate("new Promise(done => requestAnimationFrame(() => setTimeout(done)))")


def content_problems(page, fixture, surface):
    """What the open surface should show and doesn't, or shows and shouldn't."""
    expected = [(f"{surface['proof']} is visible",
                 lambda: expect(page.locator(surface["proof"]).first).to_be_visible())]
    for how, name in surface["shows"]:
        expected.append((f"shows {how} {name!r}", lambda how=how, name=name: expect(
            locate(page, how, name).first).to_be_visible()))
    for how, name in surface["absent"]:
        expected.append((f"doesn't show {how} {name!r}", lambda how=how, name=name: expect(
            locate(page, how, name)).to_have_count(0)))
    problems = [f"{claim}: {failure}" for claim, check in expected
                if (failure := attempt(check))]
    if fixture.calls != set(surface["api"]):
        problems.append(f"API calls were {sorted(fixture.calls)}, "
                        f"expected {sorted(surface['api'])}")
    return problems


def hit_problems(page, surface):
    problems = []
    for target in surface["targets"]:
        found = page.evaluate(HIT_AREA_JS, [target, surface["scope"]])
        if target == ".consent" and not found:
            # The label is the checkbox's tap target, so its edges must toggle the checkbox.
            box = page.locator(target).bounding_box()
            checkbox = page.locator(target).get_by_role("checkbox")
            for y, checked in ((box["y"] + 3, True), (box["y"] + box["height"] - 3, False)):
                page.mouse.click(box["x"] + box["width"] - 3, y)
                if checkbox.is_checked() != checked:
                    found.append("a tap at the label's edge doesn't toggle the checkbox")
        problems += [f"{target}: {problem}" for problem in found]
    return problems


def check_surface(page, fixture, matrix, surface, width, height):
    def record(name, problems):
        matrix.check(name, surface["id"], width, height, problems)

    record("content", content_problems(page, fixture, surface))

    overflow = page.evaluate(OVERFLOW_JS)
    record("h-overflow", [f"{overflow}px of horizontal overflow"] if overflow > 0 else [])
    record("non-gallery-dark", page.evaluate(NON_GALLERY_DARK_JS))

    controls = page.evaluate(EFFECTIVE_TARGET_JS, surface["scope"])
    small = [c for c in controls or [] if min(c["eff"]) < TAP_TARGET_MIN]
    record("tap-target", small if controls else ["no controls found to measure"])

    if surface["targets"]:
        record("hit-area", hit_problems(page, surface))


def check_openers(page, matrix, width, height):
    """Each opener is visible exactly where the registry offers its surface."""
    for surface in SURFACES:
        if surface["opens"]:
            offered = sr.applicable(surface, width)
            visible = page.locator(surface["opens"]).first.is_visible()
            matrix.check("opener", surface["id"], width, height, [] if visible == offered else [
                f"{surface['opens']} is {'visible' if visible else 'hidden'}, but the registry "
                f"says the surface is {'offered' if offered else 'not offered'} here"])


def run(base):
    with sync_playwright() as playwright:
        browser = launch_chromium(playwright)
        context = browser.new_context(reduced_motion="reduce")
        fixture = Fixture()
        context.route("**/api/**", fixture.handle)
        context.route("https://images.unsplash.com/**", lambda route: route.fulfill(
            content_type="image/svg+xml", body=IMAGE))
        page = context.new_page()
        matrix = Matrix(page)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        landing = next(s for s in SURFACES if s["id"] == "landing-default")
        try:
            for surface in SURFACES:
                started, first = time.monotonic(), len(matrix.rows)
                for width, height in CHECKPOINTS:
                    if not sr.applicable(surface, width):
                        continue
                    page.set_viewport_size({"width": width, "height": height})
                    visit(page, fixture, base, surface)
                    if surface["opens"]:
                        opener = page.locator(surface["opens"]).first
                        failure = attempt(lambda opener=opener: opener.click(timeout=5000))
                        if failure:
                            matrix.check("opens", surface["id"], width, height, [failure])
                            continue
                    check_surface(page, fixture, matrix, surface, width, height)
                    if surface is landing:
                        check_openers(page, matrix, width, height)
                rows = matrix.rows[first:]
                failed = sum(row["result"] == "fail" for row in rows)
                print(f"{'FAIL' if failed else 'PASS'} {surface['id']}: {len(rows)} rows, "
                      f"{failed} failed, {time.monotonic() - started:.1f}s", flush=True)

            # The registry's width limits, on both sides of each.
            for width in sorted({w for s in SURFACES for limit, step in
                                 ((s["min_width"], -1), (s["max_width"], 1)) if limit
                                 for w in (limit, limit + step)}):
                page.set_viewport_size({"width": width, "height": 900})
                visit(page, fixture, base, landing)
                matrix.check("content", landing["id"], width, 900,
                             content_problems(page, fixture, landing))
                check_openers(page, matrix, width, 900)

            # The source also requires every width between the checkpoints to work.
            for width, height in RANGE:
                page.set_viewport_size({"width": width, "height": height})
                visit(page, fixture, base, landing)
                problems = content_problems(page, fixture, landing)
                overflow = page.evaluate(OVERFLOW_JS)
                if overflow > 0:
                    problems.append(f"{overflow}px of horizontal overflow")
                matrix.check("continuous-range", landing["id"], width, height, problems)
            print(f"Checked {len(RANGE)} further sizes between the checkpoints", flush=True)
            if errors:
                matrix.failures.append({"check": "page-errors", "problems": errors})
        except Exception:
            page.screenshot(path=str(ARTIFACTS / "failure.png"), full_page=True)
            raise
        finally:
            context.close()
            browser.close()
    return matrix


def report(matrix, seconds):
    (ARTIFACTS / "result.json").write_text(json.dumps({
        "status": "failed" if matrix.failures else "passed",
        "bundle": "web/build", "seconds": round(seconds, 1),
        "surfaces": len(SURFACES), "failures": matrix.failures, "rows": matrix.rows,
        "api": "synthetic UI fixtures; server behaviour not verified",
        "platforms": ["Chromium web"], "native": "not verified",
    }, indent=2) + "\n")
    if matrix.failures:
        print(f"\nFAIL public matrix: {len(matrix.failures)} of {len(matrix.rows)} rows")
        for failure in matrix.failures[:40]:
            size = f"{failure.get('width')}x{failure.get('height')}"
            print(f"  {failure['check']} {failure.get('surface', '')} {size}: "
                  f"{failure['problems']}")
        sys.exit(1)
    print(f"PASS public matrix: {len(matrix.rows)} rows over {len(SURFACES)} surfaces "
          f"in {seconds:.0f}s", flush=True)


def main():
    if not (ROOT / "web/build/index.html").is_file():
        raise RuntimeError("Build the production workspace before the public matrix")
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    for old in [ARTIFACTS / "result.json", *ARTIFACTS.glob("failure*.png")]:
        old.unlink(missing_ok=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    vite = next(path for path in (ROOT / "web/node_modules/vite/bin/vite.js",
                                  ROOT / "node_modules/vite/bin/vite.js") if path.is_file())
    with (ARTIFACTS / "preview.log").open("w") as log:
        process = subprocess.Popen(
            ["node", str(vite), "preview", "--host", "127.0.0.1",
             "--port", str(port), "--strictPort"], cwd=ROOT / "web", stdout=log, stderr=log)
        try:
            base = f"http://127.0.0.1:{port}"
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Production preview exited during startup")
                try:
                    with urlopen(base, timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    pass
                time.sleep(0.1)
            else:
                raise RuntimeError("Production preview did not become ready")
            started = time.monotonic()
            matrix = run(base)
            report(matrix, time.monotonic() - started)
        finally:
            process.terminate()
            process.wait(timeout=10)


if __name__ == "__main__":
    main()
