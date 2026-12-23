"""Hostile build output must not get past the publish job in .github/workflows/release.yml.

Runs the workflow's own "Take exactly the files" step on zips made here. No network. Also checks
that ci.yml cannot make a release skip that job.

Usage: python3 scripts/tests/release_artifacts_test.py
"""

import hashlib
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import textwrap
import unittest
import warnings
import zipfile
from pathlib import Path

WORKFLOW = Path(__file__).parents[2] / ".github/workflows/release.yml"
CI = WORKFLOW.with_name("ci.yml")
STEP = "      - name: Take exactly the files the jobs reported"
FORBIDDEN = ["actions/checkout", "actions/download-artifact"]
LIMIT = 100 * 1024 * 1024
FILE = stat.S_IFREG | 0o644

NAME = "studio-suite-1.2.3"
SOURCE, WEB, SBOM = f"{NAME}-source.tar.gz", f"{NAME}-web.tar.gz", f"{NAME}.spdx.json"
SOURCE_FILES = [(SOURCE, b"source"), (SBOM, b"sbom"), ("notes.md", b"notes")]
GOOD_WEB = (WEB, b"web")

NOT_EXACT = "artifact does not hold exactly the expected files."
NOT_A_FILE = "The web artifact holds a link, folder or encrypted file."


def block(lines, header, indent, past_comments=False):
    """The lines under the only `header` line, up to the next one indented by `indent` or less.

    YAML ignores the indent of a comment, so a job goes on after one: pass `past_comments`. The
    text of a `run: |` script does end there.
    """
    if lines.count(header) != 1:
        raise AssertionError(f"release.yml must have exactly one line {header!r}")
    body = lines[lines.index(header) + 1 :]
    for index, line in enumerate(body):
        text = line.lstrip()
        if past_comments and text.startswith("#"):
            continue
        if text and len(line) - len(text) <= indent:
            return body[:index]
    return body


def publish_job(workflow):
    return block(workflow.splitlines(), "  publish:", 2, past_comments=True)


def forbidden_actions(workflow):
    publish = "\n".join(publish_job(workflow)).lower()
    return [action for action in FORBIDDEN if action in publish]


def publish_script():
    shell, run, *script = block(publish_job(WORKFLOW.read_text()), STEP, 6)
    if (shell, run) != ("        shell: python3 -I {0}", "        run: |"):
        raise AssertionError("The step's shell or run line changed; update this test to match.")
    return textwrap.dedent("\n".join(script))


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def write_zip(path, entries):
    """Each entry is (name, data) or (name, data, mode). Names are written exactly as given."""
    with zipfile.ZipFile(path, "w") as archive, warnings.catch_warnings():
        warnings.simplefilter("ignore")  # duplicate names
        for name, data, *mode in entries:
            entry = zipfile.ZipInfo()
            entry.filename = name
            entry.external_attr = (mode[0] if mode else FILE) << 16
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, data)


class PublishTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.release = self.root / "workspace/release"
        self.action = self.root / "_actions/attest.js"  # stands in for code that runs later
        for folder in ("workspace", "temp", "_actions"):
            (self.root / folder).mkdir()
        self.action.write_text("real")
        (self.root / "step.py").write_text(publish_script())
        write_zip(self.root / "temp/source.zip", SOURCE_FILES)
        write_zip(self.root / "temp/web.zip", [GOOD_WEB])

    def outside(self):
        """Everything outside release/, with its content."""
        return {
            path: os.readlink(path) if path.is_symlink() else path.is_file() and path.read_bytes()
            for path in self.root.rglob("*")
            if path != self.release and self.release not in path.parents
        }

    def run_step(self, **hashes):
        env = {
            "NAME": NAME,
            "RUNNER_TEMP": str(self.root / "temp"),
            "SOURCE_SHA256": sha256(b"source"),
            "SBOM_SHA256": sha256(b"sbom"),
            "NOTES_SHA256": sha256(b"notes"),
            "WEB_SHA256": sha256(b"web"),
            **hashes,
        }
        shutil.rmtree(self.release, ignore_errors=True)  # from an earlier case
        before = self.outside()
        result = subprocess.run(
            [sys.executable, "-I", str(self.root / "step.py")],
            cwd=self.root / "workspace",
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
        )
        self.assertEqual(self.outside(), before, "something outside release/ changed")
        return result

    def refuses(self, reason, web=None, source=None, **hashes):
        if web is not None:
            write_zip(self.root / "temp/web.zip", web)
        if source is not None:
            write_zip(self.root / "temp/source.zip", source)
        result = self.run_step(**hashes)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertRegex(result.stderr, rf"\A::error::.*{reason}\n\Z")

    def test_accepts_exactly_the_reported_files(self):
        result = self.run_step()
        self.assertEqual(result.returncode, 0, result.stderr)
        files = [(SOURCE, b"source"), (WEB, b"web"), (SBOM, b"sbom")]
        sums = "".join(f"{sha256(data)}  {name}\n" for name, data in files)
        self.assertEqual(
            {path.name: path.read_bytes() for path in self.release.iterdir()},
            {**dict(SOURCE_FILES), WEB: b"web", "SHA256SUMS": sums.encode()},
        )

    def test_refuses_any_other_set_of_names(self):
        cases = {
            "escape": [GOOD_WEB, ("x/../../../_actions/attest.js", b"evil")],
            "absolute path": [GOOD_WEB, (str(self.action), b"evil")],
            "backslash path": [GOOD_WEB, ("x\\..\\..\\..\\_actions\\attest.js", b"evil")],
            "extra symlink": [GOOD_WEB, ("link", b"/etc", stat.S_IFLNK | 0o777)],
            "extra directory": [GOOD_WEB, ("folder/", b"", stat.S_IFDIR | 0o755)],
            "extra file": [GOOD_WEB, ("app.dmg", b"evil")],
            "duplicate": [GOOD_WEB, GOOD_WEB],
            "missing file": [],
            # zipfile cuts a name at the NUL, which would leave exactly the expected name.
            "name with a NUL": [(f"{WEB}\0/../../evil", b"web")],
        }
        for case, web in cases.items():
            with self.subTest(case):
                self.refuses(f"The web {NOT_EXACT}", web=web)

    def test_refuses_a_missing_source_file(self):
        self.refuses(f"The source {NOT_EXACT}", source=SOURCE_FILES[:2])

    def test_refuses_a_symlink_in_place_of_the_file(self):
        self.refuses(NOT_A_FILE, web=[(*GOOD_WEB, stat.S_IFLNK | 0o777)])

    def test_refuses_a_directory_in_place_of_the_file(self):
        self.refuses(NOT_A_FILE, web=[(*GOOD_WEB, stat.S_IFDIR | 0o755)])

    def test_refuses_an_encrypted_file(self):
        path = self.root / "temp/web.zip"
        data = bytearray(path.read_bytes())
        data[6] |= 1  # the flag in the file's own header, then in the directory at the end
        data[data.rindex(b"PK\1\2") + 8] |= 1
        path.write_bytes(data)
        self.refuses(NOT_A_FILE)

    def test_refuses_an_oversized_file(self):
        # Zeros take about 100 KB in the zip. The hash is right, so only the size is wrong.
        zeros = bytes(LIMIT + 1)
        reason = "A file in the web artifact is too large."
        self.refuses(reason, web=[(WEB, zeros)], WEB_SHA256=sha256(zeros))

    def test_refuses_something_that_is_not_a_zip(self):
        (self.root / "temp/web.zip").write_bytes(b"not a zip")
        self.refuses(r"The web artifact cannot be read \(BadZipFile\).")

    def test_refuses_a_wrong_hash(self):
        for job, key in (("web", "WEB_SHA256"), ("source", "NOTES_SHA256")):
            with self.subTest(key):
                reason = f"A file in the {job} artifact is not the one its job reported."
                self.refuses(reason, **{key: sha256(b"other")})

    def test_publish_never_checks_out_or_unpacks(self):
        workflow = WORKFLOW.read_text()
        self.assertIn("actions/attest-build-provenance@", "\n".join(publish_job(workflow)))
        self.assertEqual(forbidden_actions(workflow), [])

    def test_sees_forbidden_actions_after_a_comment(self):
        workflow = WORKFLOW.read_text()
        for comment in ("# note", "  # note"):
            for action in FORBIDDEN:
                with self.subTest(comment=comment, action=action):
                    step = f"{comment}\n      - uses: {action}@v4\n{STEP}"
                    self.assertEqual(forbidden_actions(workflow.replace(STEP, step)), [action])

    def test_no_ci_job_can_be_skipped(self):
        # release.yml calls ci.yml, and `publish` needs it. GitHub skips a job that needs a called
        # workflow in which any job was skipped, so conditions belong on steps. A job that needs
        # another could be skipped too.
        jobs = CI.read_text().split("\njobs:\n")[1].splitlines()
        self.assertIn("  audit:", jobs)
        keys = [line for line in jobs if line.startswith(("    if:", "    needs:"))]
        self.assertEqual(keys, [])


if __name__ == "__main__":
    unittest.main()
