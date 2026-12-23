import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./check-release-version.mjs", import.meta.url));
const PACKAGES = ["package.json", "web/package.json", "apps/mobile/package.json"];
const APP = "apps/mobile/app.json";
const CHANGELOG = "# Changelog\n\n## [Unreleased]\n\n## [1.2.3] - 2026-12-22\n";

const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

// A temporary copy of the script and the files it reads. A null override leaves a file out.
function project(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), "release-version-"));
  roots.push(root);
  const files = {
    ...Object.fromEntries(PACKAGES.map((file) => [file, '{ "version": "1.2.3" }'])),
    [APP]: '{ "expo": { "version": "1.2.3" } }',
    "CHANGELOG.md": CHANGELOG,
    ...overrides,
  };
  for (const [file, content] of Object.entries(files)) {
    if (content === null) continue;
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  mkdirSync(join(root, "scripts"));
  copyFileSync(SCRIPT, join(root, "scripts/check-release-version.mjs"));
  return root;
}

// Run from outside the project: the result must not depend on the current directory.
function check(root, ...args) {
  const script = join(root, "scripts/check-release-version.mjs");
  return spawnSync(process.execPath, [script, ...args], { cwd: tmpdir(), encoding: "utf8" });
}

function fails(result, pattern) {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, pattern);
}

test("matching versions pass with no tag, a release tag and a candidate tag", () => {
  const root = project();
  for (const args of [[], ["v1.2.3"], ["v1.2.3-rc.1"]]) {
    const result = check(root, ...args);
    assert.equal(result.status, 0, `${args}: ${result.stderr}`);
  }
});

test("no changelog is needed without a tag", () => {
  assert.equal(check(project({ "CHANGELOG.md": null })).status, 0);
});

for (const file of [...PACKAGES.slice(1), APP]) {
  test(`a different version in ${file} fails and names it`, () => {
    const version = '"version": "1.2.2"';
    const content = file === APP ? `{ "expo": { ${version} } }` : `{ ${version} }`;
    const root = project({ [file]: content });
    for (const args of [[], ["v1.2.3"]]) {
      const result = check(root, ...args);
      fails(result, new RegExp(`^  ${file.replaceAll(".", "\\.")}: 1\\.2\\.2$`, "m"));
      assert.equal(result.stderr.match(/^ {2}/gm).length, 1, result.stderr);
    }
  });
}

test("a tag for another version fails and lists every file", () => {
  const result = check(project(), "v1.2.4");
  for (const file of [...PACKAGES, APP]) assert.ok(result.stderr.includes(`  ${file}: 1.2.3`));
  fails(result, /1\.2\.4/);
});

test("anything but vX.Y.Z or vX.Y.Z-rc.N is refused", () => {
  const root = project();
  const tags = [
    "", " ", "1.2.3", "v1.2", "v1.2.3.4", "V1.2.3", "v01.2.3", "v1.02.3", "v1.2.03",
    "v1.2.3-rc", "v1.2.3-rc.01", "v1.2.3-beta.1", "v1.2.3+build", "v1.2.3 ", "v1.2.3\n",
    "refs/tags/v1.2.3",
  ];
  for (const tag of tags) fails(check(root, tag), /is not a release tag/);
});

test("more than one argument is refused", () => {
  fails(check(project(), "v1.2.3", "v1.2.3"), /Usage/);
});

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wrap = (file, body) => (file === APP ? `{ "expo": ${body} }` : body);

for (const file of [...PACKAGES, APP]) {
  test(`${file} missing, unreadable or without a string version fails and names it`, () => {
    const noVersion = `^${escape(file)} has no version string\\.$`;
    const cases = [
      [null, `^Cannot read ${escape(file)}: ENOENT$`],
      ["{ not json", `^${escape(file)} is not valid JSON\\.$`],
      ["null", noVersion],
      [wrap(file, "{}"), noVersion],
      [wrap(file, '{ "version": 123 }'), noVersion],
      [wrap(file, '{ "version": "" }'), noVersion],
    ];
    for (const [content, message] of cases) {
      const result = check(project({ [file]: content }));
      fails(result, new RegExp(message, "m"));
      assert.doesNotMatch(result.stderr, /\n\s+at /, "no stack trace");
    }
  });

  test(`a version in ${file} that is not exactly X.Y.Z fails and names it`, () => {
    for (const version of ["banana", "0.1.0-rc.1", "01.2.3", "1.2.3 ", "v1.2.3"]) {
      const content = wrap(file, JSON.stringify({ version }));
      const message = `^${escape(file)}: ${escape(JSON.stringify(version))} is not a version`;
      fails(check(project({ [file]: content })), new RegExp(message, "m"));
    }
  });
}

test("files that agree on something that is not a version still fail", () => {
  for (const version of ["banana", "0.1.0-rc.1"]) {
    const files = [...PACKAGES, APP].map((file) => [file, wrap(file, JSON.stringify({ version }))]);
    fails(check(project(Object.fromEntries(files))), /^package\.json: .* is not a version/m);
  }
});

test("a tag needs a whole changelog heading for its final version", () => {
  const wrong = [
    "## [Unreleased]\n",
    "## [1.2.30]\n",
    "## [1x2x3]\n",
    "### [1.2.3]\n",
    "See ## [1.2.3] below.\n",
    "## [1.2.3] - soon\n",
    "## [1.2.3-rc.1]\n",
  ];
  for (const changelog of wrong) {
    const root = project({ "CHANGELOG.md": changelog });
    for (const tag of ["v1.2.3", "v1.2.3-rc.1"]) fails(check(root, tag), /CHANGELOG\.md/);
  }
  fails(check(project({ "CHANGELOG.md": null }), "v1.2.3"), /CHANGELOG\.md/);
});

test("the changelog heading may be undated and use CRLF line endings", () => {
  for (const changelog of ["## [1.2.3]\n", "# Log\r\n\r\n## [1.2.3] - 2026-12-22\r\n"]) {
    const result = check(project({ "CHANGELOG.md": changelog }), "v1.2.3");
    assert.equal(result.status, 0, result.stderr);
  }
});
