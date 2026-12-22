#!/usr/bin/env bash
# Tests scripts/verify-release-tag.sh in a temporary repository with throwaway keys.
#
# Usage: bash scripts/tests/verify_release_tag_test.sh
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
script="$root/scripts/verify-release-tag.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Never read or write the caller's Git configuration.
unset GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_GRAFT_FILE
export GIT_CONFIG_GLOBAL="$tmp/gitconfig" GIT_CONFIG_SYSTEM=/dev/null
: >"$GIT_CONFIG_GLOBAL"
export GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.invalid

for key in listed other; do
  ssh-keygen -q -t ed25519 -N '' -C "$key" -f "$tmp/$key"
done
signers="$tmp/allowed_signers"
printf 'release-signer namespaces="git" %s\n' "$(cut -d' ' -f1,2 "$tmp/listed.pub")" >"$signers"

git init -q --bare -b main "$tmp/origin.git"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git remote add origin "$tmp/origin.git"
git commit -q --allow-empty -m first
first=$(git rev-parse HEAD)
git commit -q --allow-empty -m second
git push -q origin main

passed=0
failed=0

# check NAME EXIT TEXT COMMAND...: the exit status must match and the output must contain TEXT.
check() {
  local name=$1 want=$2 text=$3 output status=0
  shift 3
  output=$("$@" 2>&1) || status=$?
  if [[ $status == "$want" && $output == *"$text"* ]]; then
    passed=$((passed + 1))
    echo "ok - $name"
  else
    failed=$((failed + 1))
    echo "not ok - $name (exit $status, expected $want with \"$text\")"
    echo "$output" | sed 's/^/    /'
  fi
}
accepts() { check "$1" 0 "Verified: $2 " bash "$script" "$2" "$signers"; }
rejects() { check "$1" 1 "$3" bash "$script" "$2" "$signers"; }

sign() { # KEY TAG [TARGET]
  git -c gpg.format=ssh -c user.signingkey="$tmp/$1" tag -s -m "$2" "$2" "${3:-HEAD}"
}

# Trusted tags.
sign listed v1.0.0-rc.1
accepts "signed by the listed key on main" v1.0.0-rc.1
sign listed v1.0.1 "$first"
accepts "signed, on an earlier commit of main" v1.0.1

# Untrusted tags.
sign other v1.1.0
rejects "signed by an unlisted key" v1.1.0 "not signed by a listed key"
git tag -a -m unsigned v1.1.1
rejects "annotated but unsigned" v1.1.1 "not signed by a listed key"
git tag v1.1.2
rejects "lightweight" v1.1.2 "not an annotated tag"
git switch -q -c side
git commit -q --allow-empty -m side
sign listed v1.1.3
git switch -q main
rejects "signed, but the commit is not on main" v1.1.3 "not on origin/main"
rejects "tag does not exist" v1.1.4 "no tag"

# Local grafts that make the commit outside main look like a parent of main.
echo "$(git rev-parse main) $(git rev-parse side)" >"$tmp/grafts"
check "graft file named in the environment" 1 "not on origin/main" \
  env GIT_GRAFT_FILE="$tmp/grafts" bash "$script" v1.1.3 "$signers"
mkdir -p .git/info
cp "$tmp/grafts" .git/info/grafts
rejects "graft file in the repository" v1.1.3 "not on origin/main"
rm .git/info/grafts

# Tag objects that are not what their name says.
git update-ref refs/tags/v1.0.0 "$(git rev-parse refs/tags/v1.0.0-rc.1)"
rejects "signed object of another tag" v1.0.0 "does not name itself v1.0.0"
edited=$(git cat-file tag v1.0.0-rc.1 | sed 's/^tag .*/tag v1.2.0/' | git hash-object -t tag -w --stdin)
git update-ref refs/tags/v1.2.0 "$edited"
rejects "renamed after signing" v1.2.0 "not signed by a listed key"
git -c advice.nestedTag=false -c gpg.format=ssh -c user.signingkey="$tmp/listed" \
  tag -s -m nested v1.2.1 refs/tags/v1.0.0-rc.1
rejects "points to another tag" v1.2.1 "does not point directly to a commit"
git replace "$(git rev-parse refs/tags/v1.1.1)" "$(git rev-parse refs/tags/v1.0.0-rc.1)" -f
git update-ref refs/tags/v1.0.0-rc.1 "$(git rev-parse refs/tags/v1.1.1)"
rejects "replaced locally by a trusted object" v1.0.0-rc.1 "does not name itself"
git replace -d "$(git rev-parse refs/tags/v1.1.1)" >/dev/null

# Branches that share a tag's name.
sign listed v1.3.0
git branch v1.3.0 side
accepts "a branch has the same name" v1.3.0
git branch v1.3.1
rejects "only a branch has the name" v1.3.1 "no tag"
git update-ref refs/heads/refs/tags/v1.3.2 "$(git rev-parse HEAD)"
rejects "only a branch has the full tag name" v1.3.2 "no tag"

# The caller's Git configuration. The fake program approves every signature.
cat >"$tmp/approve" <<'APPROVE'
#!/bin/sh
echo
echo '[GNUPG:] GOODSIG 0000000000000000 Fake'
echo '[GNUPG:] VALIDSIG 0 0 0 0 0 0 0 0 0 0'
echo '[GNUPG:] TRUST_ULTIMATE 0 pgp'
echo 'Good "git" signature for fake with ED25519 key SHA256:fake'
APPROVE
chmod +x "$tmp/approve"
printf 'anyone %s\n' "$(cut -d' ' -f1,2 "$tmp/other.pub")" >"$tmp/other_signers"
hostile() { # git config arguments, e.g. --global
  git config "$@" gpg.format openpgp
  git config "$@" gpg.program "$tmp/approve"
  git config "$@" gpg.x509.program "$tmp/approve"
  git config "$@" gpg.ssh.program "$tmp/approve"
  git config "$@" gpg.ssh.allowedSignersFile "$tmp/other_signers"
  git config "$@" alias.verify-tag '!true'
  git config "$@" alias.merge-base '!true'
}
foreign() { # TAG LABEL: a tag with a signature of another type
  git update-ref "refs/tags/$1" "$(printf '%s\n' "object $(git rev-parse HEAD)" "type commit" \
    "tag $1" "tagger Test <test@example.invalid> 1700000000 +0000" "" "$1" \
    "-----BEGIN $2-----" "" "AAAA" "-----END $2-----" | git hash-object -t tag -w --stdin)"
}
foreign v1.4.0 "PGP SIGNATURE"
foreign v1.4.1 "SIGNED MESSAGE"
# Git itself would refuse the listed key at this trust level.
git config --global gpg.minTrustLevel ultimate
for scope in --global --local; do
  hostile "$scope"
  accepts "hostile $scope config, listed key" v1.3.0
  rejects "hostile $scope config, unlisted key" v1.1.0 "not signed by a listed key"
  rejects "hostile $scope config, PGP signature" v1.4.0 "not signed by a listed key"
  rejects "hostile $scope config, X.509 signature" v1.4.1 "not signed by a listed key"
  for section in gpg gpg.x509 gpg.ssh alias; do
    git config "$scope" --remove-section "$section"
  done
done

# Settings passed through the environment. This one would refuse the listed key.
check "GIT_CONFIG_COUNT settings" 0 "Verified: v1.3.0 " \
  env GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=gpg.minTrustLevel GIT_CONFIG_VALUE_0=ultimate \
  bash "$script" v1.3.0 "$signers"
check "GIT_CONFIG_PARAMETERS settings" 0 "Verified: v1.3.0 " \
  env GIT_CONFIG_PARAMETERS="'gpg.minTrustLevel=ultimate'" bash "$script" v1.3.0 "$signers"

# The signers file.
check "signers file given relative to a subdirectory" 0 "Verified: v1.3.0 " \
  bash -c 'mkdir -p sub && cd sub && bash "$1" v1.3.0 ../../allowed_signers' _ "$script"
check "missing signers file" 1 "cannot read" bash "$script" v1.3.0 "$tmp/absent"
: >"$tmp/empty"
check "empty signers file" 1 "lists no keys" bash "$script" v1.3.0 "$tmp/empty"
printf '# no key yet\n\n  \n' >"$tmp/comments"
check "signers file with only comments" 1 "lists no keys" bash "$script" v1.3.0 "$tmp/comments"
# The reason changes once the owner lists the first key.
own_signers="$root/.github/allowed_signers"
reason="lists no keys"
if grep -q '^release-signer ' "$own_signers"; then reason="not signed by a listed key"; fi
check "the repository's own signers file refuses a throwaway key" 1 "$reason" \
  bash "$script" v1.3.0 "$own_signers"

# Arguments.
check "no arguments" 2 "Usage:" bash "$script"
check "one argument" 2 "Usage:" bash "$script" v1.3.0
check "three arguments" 2 "Usage:" bash "$script" v1.3.0 "$signers" extra
for tag in "" 1.3.0 v1.3 v01.3.0 v1.3.0-beta.1 v1.3.0-rc.01 refs/tags/v1.3.0 --help $'v1.3.0\n'; do
  rejects "malformed tag name $(printf '%q' "$tag")" "$tag" "is not a release tag"
done

# No origin/main to compare with.
git update-ref -d refs/remotes/origin/main
git branch origin/main
rejects "origin/main was not fetched" v1.3.0 "no origin/main"

echo "$passed passed, $failed failed"
[[ $failed == 0 ]]
