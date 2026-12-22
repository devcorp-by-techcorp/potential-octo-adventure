#!/usr/bin/env bash
# Release gate: succeed only for a release tag that names itself, points directly to a commit on
# origin/main and is signed by a key in the allowed signers file. Anything else fails.
#
# Reads local refs, so fetch the real tag object and origin/main first.
#
# Usage: bash scripts/verify-release-tag.sh <tag> <allowed-signers-file>
set -euo pipefail
export LC_ALL=C

fail() {
  echo "verify-release-tag: $1" >&2
  exit 1
}

if (($# != 2)); then
  echo "Usage: bash scripts/verify-release-tag.sh <tag> <allowed-signers-file>" >&2
  exit 2
fi
tag=$1
signers=$2

# The same tag format as check-release-version.mjs.
number='(0|[1-9][0-9]*)'
[[ $tag =~ ^v$number\.$number\.$number(-rc\.$number)?$ ]] ||
  fail "$(printf '%q' "$tag") is not a release tag (vX.Y.Z or vX.Y.Z-rc.N)."

[[ -f $signers && -r $signers ]] || fail "cannot read the signers file $signers."
grep -qE '^[[:space:]]*[^#[:space:]]' "$signers" || fail "$signers lists no keys."
# Git may change directory before it opens the file, so give it an absolute path.
signers=$(cd "$(dirname "$signers")" && pwd)/$(basename "$signers")

# Ignore the caller's Git settings. Settings in the repository itself still load, so the ones that
# matter are overridden on the verify-tag command line.
unset GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
# Ignore local replacement objects and grafts, which can make history look different. Naming a
# graft file also stops Git reading .git/info/grafts. This one cannot exist; an empty file would
# make Git print a deprecation hint.
export GIT_NO_REPLACE_OBJECTS=1 GIT_GRAFT_FILE=/dev/null/none

# show-ref --verify takes full ref names only, so a branch can never stand in for the tag. From
# here on, use object IDs.
object=$(git show-ref --verify --hash "refs/tags/$tag" 2>/dev/null) || fail "there is no tag $tag."
main=$(git show-ref --verify --hash refs/remotes/origin/main 2>/dev/null) ||
  fail "there is no origin/main; fetch it first."

[[ $(git cat-file -t "$object") == tag ]] || fail "$tag is not an annotated tag."

# verify-tag does not compare the name inside the signed object with the ref, so a signed tag
# could otherwise be pushed again under another name.
{
  IFS= read -r target_line
  IFS= read -r type_line
  IFS= read -r name_line
} < <(git cat-file tag "$object")
[[ $name_line == "tag $tag" ]] || fail "the tag object does not name itself $tag."
[[ $type_line == "type commit" ]] || fail "$tag does not point directly to a commit."
commit=${target_line#object }

# Git picks the program from the signature's own type, whatever gpg.format says, so turn off the
# types that do not use the signers file.
git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$signers" -c gpg.ssh.program=ssh-keygen \
  -c gpg.openpgp.program=false -c gpg.x509.program=false verify-tag "$object" ||
  fail "$tag is not signed by a listed key."

git merge-base --is-ancestor "$commit" "$main" || fail "$tag points to $commit, not on origin/main."

echo "Verified: $tag (tag object $object, commit $commit)"
