# Releasing

A release starts with a **tag**: a permanent name, such as `v1.0.0`, for one exact version of the
code. You sign the tag on your own computer with a key only you have. Pushing it makes GitHub
draft a release, but only if the tag:

- is signed by a key listed in [`.github/allowed_signers`](../.github/allowed_signers) on `main`;
- points to a commit on `main`;
- matches the version files and has a section in [`CHANGELOG.md`](../CHANGELOG.md);
- passes every CI check (a final tag skips the [dependency audits](#1-prepare-the-version)).

You publish the draft yourself. Nothing here deploys anything.

There are two kinds of tag. `v1.0.0-rc.1` is a **release candidate**: a rehearsal, never deployed
to customers. `v1.0.0` is the final release, on the same commit as the candidate that worked.

Replace `OWNER/REPO` below with the name in the repository's web address.

## One-time setup

Do all four parts before the first tag. While `.github/allowed_signers` lists no key, every tag is
refused.

### 1. Create the release key

Do this on your own computer, never in a cloud session. You get two files:

| File | What it is | Where it goes |
| --- | --- | --- |
| `studio_release` | Private half | Stays on your computer. Never send, upload or commit it. |
| `studio_release.pub` | Public half | Safe to share. This is the half to send. |

With a hardware security key (such as a YubiKey), the private file is useless without the device,
so prefer one if you have it.

**Open a terminal** with Git 2.34 or later (`git --version` shows yours).

- macOS: open Terminal.
- Linux: open your terminal.
- Windows: install [Git for Windows](https://git-scm.com/download/win), then open **Git Bash**. Use
  Git Bash, not PowerShell, for every command on this page.

**Create the key.** Choose one command. Enter a strong passphrase when asked, and keep it in your
password manager.

```bash
mkdir -p ~/.ssh

# With a hardware security key plugged in (preferred). Touch it when it blinks.
ssh-keygen -t ed25519-sk -C studio-release -f ~/.ssh/studio_release

# Without one.
ssh-keygen -t ed25519 -C studio-release -f ~/.ssh/studio_release
```

If the hardware command fails:

- macOS: the built-in `ssh-keygen` may not support hardware keys. Install [Homebrew](https://brew.sh),
  run `brew install openssh`, open a new terminal and try again.
- Linux: install your distribution's `libfido2` package and try again.
- Windows: use the full path `/c/Windows/System32/OpenSSH/ssh-keygen.exe` in place of `ssh-keygen`.
- "Feature not supported" usually means the device is too old for `ed25519-sk`. Use the second
  command instead.

**Record the fingerprint.** Save the `SHA256:…` value this prints in your password manager. It is
how you will recognise your own key later.

```bash
ssh-keygen -lf ~/.ssh/studio_release.pub
```

### 2. Share the public half

1. Show it with `cat ~/.ssh/studio_release.pub`. It is one line starting with `ssh-ed25519` or
   `sk-ssh-ed25519@openssh.com`. If you see `BEGIN OPENSSH PRIVATE KEY`, stop: that is the wrong
   file.
2. Send that line to whoever is preparing the change. It is added to `.github/allowed_signers`
   through a pull request, without the last word:

   ```text
   release-signer namespaces="git" ssh-ed25519 AAAA…
   ```

3. Before you merge, compare the long `AAAA…` value with your own file.
4. On GitHub, open your **Settings** → **SSH and GPG keys** → **New SSH key**. Set **Key type** to
   **Signing Key**, not Authentication Key, and paste the same line. GitHub then shows your tags as
   Verified. The release checks do not depend on this.

### 3. Set up Git for this repository only

Run these inside your copy of the repository. `--local` leaves your other projects alone.

```bash
git config --local gpg.format ssh
git config --local user.signingkey ~/.ssh/studio_release
git config --local user.name "Release signer"
git config --local user.email "YOUR-NOREPLY-ADDRESS"
```

The name and email become a permanent, public part of each tag. Use the `noreply` address shown in
your GitHub **Settings** → **Emails**, not your personal address.

If you needed a different `ssh-keygen` to create a hardware key, tell Git to use it too:

```bash
# macOS with Homebrew
git config --local gpg.ssh.program "$(brew --prefix)/bin/ssh-keygen"
# Windows
git config --local gpg.ssh.program "C:/Windows/System32/OpenSSH/ssh-keygen.exe"
```

### 4. Protect `main` and the tags on GitHub

GitHub runs the release workflow **as it is written at the tagged commit**. Someone able to push
a `v*` tag could tag a commit whose workflow has the checks removed, and publish what they like.
The checks cannot prevent that from inside, so the tag rulesets below are part of the protection,
not an extra.

In the repository, open **Settings** → **Rules** → **Rulesets** and create three rulesets. Set each
one's **Enforcement status** to **Active**.

**Ruleset 1: `main`** (New branch ruleset)

- Bypass list: empty.
- Target branches: **Include default branch**.
- **Restrict deletions**: on.
- **Block force pushes**: on.
- **Require a pull request before merging**: on, with **Required approvals** at 0 if you work alone,
  because GitHub does not let you approve your own pull request.
- **Require status checks to pass before merging**: on, with these four checks:
  - `backend (ruff + pytest)`
  - `web (eslint + build + browser regressions)`
  - `production web image and routing`
  - `R0 standard-library infrastructure tests`

  Leave out the fifth check, `dependency audits`, on purpose. It fails when a serious fault is
  published in a package the project uses, which can happen on any day. If it were required, it
  would block every pull request, including unrelated fixes. Check it yourself before tagging.

**Ruleset 2: `release tags: create`** (New tag ruleset)

- Bypass list: **Repository admin**, set to **Always allow**.
- Target tags: **Include by pattern**, `v*`.
- **Restrict creations**: on. Turn every other rule off.

**Ruleset 3: `release tags: never change`** (New tag ruleset)

- Bypass list: empty, so this applies to you too.
- Target tags: **Include by pattern**, `v*`.
- **Restrict updates**, **Restrict deletions** and **Block force pushes**: on.

The tag rules must be two rulesets. A bypass covers a whole ruleset, so with only one, the person
allowed to create tags could also move and delete them.

Everyone with admin access can create tags under ruleset 2, and can also edit or delete the rulesets.
Keep yourself as the only one:

- Check **Settings** → **Collaborators and teams** for people or teams with the **Admin** role.
- If the repository belongs to an organization, also open the organization's **People** page and check
  who has the **Owner** role. Organization owners have admin access to every repository, even if they
  are not listed under Collaborators and teams.
- Check that no ruleset's bypass list has gained a role, team or app you did not add. GitHub lets
  repository admins, organization owners and, in an enterprise, enterprise owners be added there.

## Cut a release

### 1. Prepare the version

In a pull request:

- set the new version, such as `1.0.0`, in `package.json`, `web/package.json`,
  `apps/mobile/package.json` and `apps/mobile/app.json`;
- in `CHANGELOG.md`, move the **Unreleased** entries under a heading such as
  `## [1.0.0] - 2027-01-31`.

Never put `-rc.1` in these files: the candidate and the final release share them. Merge the pull
request and wait for CI on `main` to pass, **including `dependency audits`**. GitHub doesn't enforce
that one, so look for it. If it fails, update the package first.

The audits also run on a candidate tag. They are skipped on a final tag, such as `v1.0.0`: otherwise
a fault published after the candidate passed would use up the version number. So check again just
before you tag the final release, on **the candidate's commit**: `main` may have moved on, and its
latest run can then pass or fail for different packages. Run `git rev-parse "v1.0.0-rc.1^{commit}"`
to find the commit, open the CI run for that commit on `main`, and re-run its `dependency audits`
job to get that day's result.

### 2. Tag a release candidate

In your copy of the repository:

```bash
git switch main
git pull --ff-only
git tag -s v1.0.0-rc.1 -m "Studio Suite 1.0.0-rc.1" origin/main
git show origin/main:.github/allowed_signers > ../release_signers
bash scripts/verify-release-tag.sh v1.0.0-rc.1 ../release_signers
```

The last command must end with `Verified: v1.0.0-rc.1`. If it does not, the tag exists only on your
computer: delete it with `git tag -d v1.0.0-rc.1`, fix the cause and start again. When it does, push
that one tag:

```bash
git push origin refs/tags/v1.0.0-rc.1
```

After this, the tag is permanent.

### 3. Check and publish the draft

1. Open **Actions** → **Release** and wait for the run to finish.
2. Open **Releases** and check the draft: the tag, the notes and four files (source, web files,
   `.spdx.json` list of dependencies, and `SHA256SUMS`).
3. Select **Edit**, then **Publish release**. A candidate is marked as a pre-release.

If the run fails:

- **A temporary fault**, such as a network error: open the run and choose **Re-run failed jobs**.
- **"already has a release"**: an earlier run got that far. Nothing was changed. If that release is a
  draft you do not want, delete the draft on the Releases page (not the tag) and re-run.
- **"The trusted keys on main changed"**: choose **Re-run all jobs**, so that the signature is checked
  against the current list.
- **A real fault in a candidate**: fix it through a pull request, then tag the new commit
  `v1.0.0-rc.2`. Do not reuse or move the old tag.
- **A real fault in a final release**, such as `v1.0.0`: that version number is used up, even though
  nothing was published. Fix the fault through a pull request that also sets the four version files
  to `1.0.1` and renames the changelog heading to `## [1.0.1] - DATE`. Then start again with
  `v1.0.1-rc.1`.

### 4. Tag the final release

Test the candidate first. Then tag **the same commit**, so that you release exactly what you
tested. Here `v1.0.0-rc.1` is the candidate that passed:

```bash
git fetch origin
git tag -s v1.0.0 -m "Studio Suite 1.0.0" "v1.0.0-rc.1^{commit}"
git show origin/main:.github/allowed_signers > ../release_signers
bash scripts/verify-release-tag.sh v1.0.0 ../release_signers
git push origin refs/tags/v1.0.0
```

Keep the `^{commit}` ending. Without it, the new tag points to the old tag instead of the code, and
is refused. Then check and publish the draft as before.

## Verify a release

Anyone can do this. Start from a fresh copy, so that nothing on your computer affects the result:

```bash
git clone https://github.com/OWNER/REPO.git release-check
cd release-check
bash scripts/verify-release-tag.sh v1.0.0 .github/allowed_signers
```

Check both lines of the result:

- `Good "git" signature for release-signer with … key SHA256:…`: the fingerprint must be the one
  you recorded when you created the key. This matters because the list of trusted keys comes from
  the same repository.
- `Verified: v1.0.0 (tag object …, commit …)`.

To check downloaded release files, put them all in one folder and run this there (on macOS, use
`shasum -a 256 -c SHA256SUMS`):

```bash
sha256sum -c SHA256SUMS
```

With the [GitHub CLI](https://cli.github.com), you can also check that this repository's release
workflow built a file from that tag:

```bash
gh attestation verify studio-suite-1.0.0-web.tar.gz --repo OWNER/REPO \
  --signer-workflow OWNER/REPO/.github/workflows/release.yml --source-ref refs/tags/v1.0.0
```

What a passing check means depends on the file:

- **Source archive and dependency list**: made directly from the tagged commit, by a job that runs
  no third-party packages from the project.
- **Web files**: proves that this workflow published this exact file for that tag. It does **not**
  prove that the file contains only what the source code says. Building it runs third-party packages,
  and a malicious one could change the result before it is attested. Such a package cannot change the
  other files: the publishing job never unpacks or runs what the web build sends it. It reads the
  one file it expects and refuses anything else. To check for yourself, build the web files from
  the source archive on another computer and compare them. That finds a change made only on
  GitHub's side, not one made by a package that does the same thing everywhere.

## Roll back

To undo a release, deploy the previous version again. **Never move or delete a tag**: people may
already have it, and a name that changes meaning cannot be trusted.

1. In Railway, redeploy the last good deployment of the web and backend services, as described in
   [deployment](deployment.md#verification-and-rollback). To find the commit behind a version, run
   `git rev-parse "v1.0.0^{commit}"`.
2. On GitHub, edit the bad release and add a line at the top of its notes saying not to use it.
3. Fix the fault through a pull request and release a new version, such as `1.0.1`.

## If the key is lost or exposed

**Lost, and nobody else can have it** (a broken computer, a forgotten passphrase, or a lost hardware
key that also needs a passphrase):

1. Create a new key as above, with a new file name.
2. In a pull request, add the new line to `.github/allowed_signers`. Keep the old line, so that
   earlier releases still verify.
3. Add the new key to GitHub as a signing key.

**Exposed, or you are not sure** (a stolen computer, or the private file was sent, uploaded or
committed). Act the same day:

1. In a pull request, delete the key's line from `.github/allowed_signers` and merge it. From then
   on, no new tag signed by it can produce a release.
2. Open **Actions** → **Release**. Cancel every run that has not finished, and delete old failed or
   cancelled runs, so that nobody can re-run them. A run that had already checked the signature stops
   if the list of keys has changed, but do not rely on that alone.
3. Open **Releases** and delete every unpublished draft whose tag was signed with that key. Delete the
   draft only, never the tag.
4. Check **Releases** and the list of tags for anything you did not make. Mark any such release as
   not to be used, and redeploy a version you trust if it was deployed.
5. Check your GitHub account too: change the password, and review **Settings** → **Sessions** and
   **SSH and GPG keys**. Remove the old signing key there.
6. Create a new key and add its line. Release a new version signed with it.

Once the line is gone, releases signed with the old key no longer verify, and should not: whoever
has the key can also choose the date on a signature. Rely on versions signed with the new key.

Do not try to clean up by deleting tags or rewriting history.

## Limits and follow-ups

- Every action in the workflows is pinned to a full commit ID, with its version in a comment.
  Dependabot proposes updates each week. Before merging one, check that the commit is the one the
  version's tag points to in the action's own repository.
- Dependabot doesn't update the Syft image in `release.yml`, the MongoDB image in
  `backend/tests/start_mongodb.sh` and `scripts/cloud-env-setup.sh`, or `pip-audit` in `ci.yml`.
  Update those by hand.
- Some build inputs are **not pinned by hash**, listed below.
- The signature shows who approved the code. The checksums and attestation show which files the
  workflow published for it, with the limit on the web files explained under
  [Verify a release](#verify-a-release). None of them shows that the code is free of faults.

### Build inputs not pinned by hash

The npm and Python packages, the actions, and the Node, Caddy, MongoDB and Syft images are all pinned
by hash. These are not, so a later run can use different contents:

| Input | Fixed by | Used for |
| --- | --- | --- |
| GitHub's runner images, with the tools on them (Git, Docker, `gh`, `jq`, `tar`, Python) | `ubuntu-24.04` or `ubuntu-latest` only | Every job, including the release files |
| Node.js from `setup-node` | Major version, `22` | Checks, and building the release's web files |
| Python from `setup-python` | `3.11` | Checks |
| pnpm | Exact version, `10.34.3` | Checks, the release's web files and the web image |
| `pip-audit` | Exact version, but not the packages it brings with it | The dependency audits |
| Chromium and the Ubuntu packages it needs | Chromium by the Playwright version; the packages not at all | Browser tests |
| Railway's builder (Railpack) and the Python it installs | `3.11`, in `backend/.python-version` | The backend that Railway runs |

So building the same tag twice may not give identical web files.
