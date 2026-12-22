// Release gate: check that the root, web and mobile versions agree, and, for a tag, that they
// match it and the changelog has a section for it. Anything unreadable fails.
//
// Usage: node scripts/check-release-version.mjs [vX.Y.Z | vX.Y.Z-rc.N]

import { readFileSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const NUMBER = "(?:0|[1-9]\\d*)";
const VERSION = `${NUMBER}\\.${NUMBER}\\.${NUMBER}`;
const TAG = new RegExp(`^v(${VERSION})(?:-rc\\.${NUMBER})?$`);
const EXACT_VERSION = new RegExp(`^${VERSION}$`);
const VERSION_FILES = [
  ["package.json", (json) => json?.version],
  ["web/package.json", (json) => json?.version],
  ["apps/mobile/package.json", (json) => json?.version],
  ["apps/mobile/app.json", (json) => json?.expo?.version],
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function read(file) {
  try {
    return readFileSync(new URL(file, ROOT), "utf8");
  } catch (error) {
    return fail(`Cannot read ${file}: ${error.code ?? error.message}`);
  }
}

function versionIn(file, pick) {
  const text = read(file);
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    fail(`${file} is not valid JSON.`);
  }
  const version = pick(json);
  if (typeof version !== "string" || !version) fail(`${file} has no version string.`);
  if (!EXACT_VERSION.test(version)) {
    fail(`${file}: ${JSON.stringify(version)} is not a version (X.Y.Z, no leading zeros).`);
  }
  return [file, version];
}

const args = process.argv.slice(2);
if (args.length > 1) fail("Usage: node scripts/check-release-version.mjs [tag]");

// An empty argument is still a tag: an unset workflow variable must not skip the tag checks.
const tag = args[0];
let release;
if (tag !== undefined) {
  release = TAG.exec(tag)?.[1];
  if (!release) fail(`${JSON.stringify(tag)} is not a release tag (vX.Y.Z or vX.Y.Z-rc.N).`);
}

const versions = VERSION_FILES.map(([file, pick]) => versionIn(file, pick));
const expected = release ?? versions[0][1];
const mismatched = versions.filter(([, version]) => version !== expected);
if (mismatched.length) {
  const source = release ? `tag ${tag}` : versions[0][0];
  const list = mismatched.map(([file, version]) => `  ${file}: ${version}`).join("\n");
  fail(`Versions that do not match ${expected} (from ${source}):\n${list}`);
}

if (release) {
  const heading = new RegExp(
    `^## \\[${release.replaceAll(".", "\\.")}\\](?: - \\d{4}-\\d{2}-\\d{2})?$`,
  );
  if (!read("CHANGELOG.md").split(/\r?\n/).some((line) => heading.test(line))) {
    fail(`CHANGELOG.md has no "## [${release}]" heading.`);
  }
}

console.log(`Versions match: ${expected}${tag === undefined ? "" : ` (tag ${tag})`}`);
