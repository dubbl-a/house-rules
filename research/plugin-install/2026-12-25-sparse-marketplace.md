# Sparse marketplace install: `house upgrade --apply` failed on it, and is fixed (2026-12-25)

Research note for issue #1023. It asked whether `claude plugin marketplace add <source> --sparse .claude-plugin plugins/house` works for install, update and pin. Install and update held. The first trial's `house upgrade --apply` failed, and the fix landed with this note, so the README offers the sparse install as optional from plugin 0.34.1 (see "Outcome: the fix" at the end). The sections before it record the first trial, of 0.34.0.

On a sparse install, 0.34.0's `house upgrade --apply` edits the `ref` in the settings entry and then runs `claude plugin marketplace add` without `--sparse`. Claude Code refuses that add, because its source no longer matches the entry's `sparsePaths`. The command stops with the settings on the new tag and `known_marketplaces.json` on the old one, and the next session loads no house plugin, so no branch guard either.

## Method

Claude Code 2.1.358, git 2.54.0, Node 26.15.1, macOS. Each arm had its own empty `CLAUDE_CONFIG_DIR`, checked with `claude plugin marketplace list` before anything was added. The control for each sparse arm was the same commands without `--sparse`.

The scratch configs were not logged in. Sessions were `claude -p --model claude-haiku-5-5 --output-format stream-json --verbose --include-hook-events "ok"` in a scratch git repo holding a minimal `house.json`. Each ended with "Not logged in", so what follows about a session comes from its init event and hook events.

## Step 1: install

`claude plugin marketplace add dubbl-a/house-rules [--sparse .claude-plugin plugins/house]`, then `claude plugin install house-rules@house-rules --scope user`. The source was `main` at aade020 (plugin 0.34.0).

| Check | Sparse | Full |
|---|---|---|
| Skills, agents in the init event | 13, 6 | 13, 6 |
| Hook types in `claude plugin details` | 6 | 6 |
| SessionStart, UserPromptSubmit hook runs, all exit 0 | 4, 2 | 4, 2 |
| `diff -r` of the installed plugin folder | identical | identical |
| Marketplace folder, `du -sk` | 3,248 KB | 19,784 KB |
| its `.git` | 980 KB | 4,156 KB |
| Files on disk outside `.git` | 170 | 1,179 |
| Installed plugin cache, `du -sk` | 1,680 KB | 1,680 KB |

The one difference in hook output was two bytes, from the longer config folder name. The sparse checkout is in cone mode, so it holds the repo's root files (`CHANGELOG.md` among them) as well as the two folders. The `github` source was cloned shallow with `blob:none`.

## Step 2: update from v0.33.1 to v0.34.0

A local bare clone stood in for the marketplace, so that its `main` could be set to v0.33.1 and then moved to v0.34.0. `claude plugin marketplace add` refuses a `file://` URL ("Invalid marketplace source format"), so `git http-backend` served the clone on loopback. After the move: `claude plugin marketplace update house-rules`, then `claude plugin update house-rules@house-rules`.

| Check | Sparse | Full |
|---|---|---|
| Installed version | 0.33.1 to 0.34.0 | 0.33.1 to 0.34.0 |
| Still sparse on the two paths | yes | n/a |
| Scoped files on disk, against the 152 tracked at v0.34.0 | 152 | 152 |
| Marketplace `plugins/house` against `git archive` of v0.34.0 | identical | identical |
| Installed folder against the same | identical but for `.in_use` | identical but for `.in_use` |
| Empty files | 0 | 0 |
| Skills, agents in a new session | 13, 6 | 13, 6 |

The update logged "Replacing the existing marketplace clone" in both arms, and the new clone kept the sparse setting. This `git` URL source was cloned without `blob:none`, so the sparse folder was larger than in step 1: about 6,500 KB, against 19,836 KB full.

## Step 3: pin

`claude plugin marketplace add 'dubbl-a/house-rules#v0.33.1' [--sparse ...]` and install, then the installed CLI (`node <installPath>/scripts/house`) run from the scratch repo. A second pair of arms did the same unpinned, from `main`.

| Command | Sparse | Full |
|---|---|---|
| Add at the tag, install | 0.33.1, sparse kept | 0.33.1 |
| `house upgrade`, `house upgrade --pin` (plan) | same plan as full | plan |
| `house changes 0.33.1 0.34.0` | same output as full | 17,878 bytes |
| `house doctor` before the upgrade | same output as full | report |
| Pinned, `house upgrade --apply` | **exit 1, step 2 refused** | upgraded to v0.34.0 |
| Session after it | **no house plugin** | 13 skills, 6 agents |
| Unpinned, `house upgrade --apply` | exit 2, asks for `--pin` | same |
| Unpinned, the two commands it prints to stay unpinned | ran, sparse kept | ran |
| Unpinned, `house upgrade --apply --pin` | **exit 1, step 2 refused** | upgraded to v0.34.0 |

The refusal:

    Cannot add marketplace "house-rules": its source doesn't match its extraKnownMarketplaces entry in user or managed settings; add it from the source that entry lists, or change the entry.

What `--apply` does to the sparse setting: the settings entry keeps `sparsePaths`, since only `ref` is edited (and `sha` removed). The add it runs carries no `--sparse`, so it is refused and nothing else changes: the clone stays sparse on the old tag.

Recovery, on the broken sparse config:

- The rollback the command prints (`upgrade v0.33.1 --apply --allow-downgrade`) is refused the same way and exits 1, but it first puts the old `ref` back, and the next session loaded 0.33.1.
- Restoring the settings backup also brought 0.33.1 back.
- `claude plugin marketplace add 'dubbl-a/house-rules#v0.34.0' --scope user --sparse .claude-plugin plugins/house`, then `claude plugin update house-rules@house-rules -s user`, upgraded it and kept it sparse. The matching `--sparse` is what the CLI's add lacks.

The unauthenticated release list began answering HTTP 403 partway through. The rollback run set `HOUSE_RELEASES_FIXTURE`, the CLI's test seam. In the full arms, one `house upgrade` plan and one `house doctor` run, both after the upgrade, could not read the list.

No read outside `.claude-plugin/` and `plugins/house/` turned up. The plugin runs from its cache folder, which holds `plugins/house` only in both arms, and `house changes` reads the release list, not `CHANGELOG.md`.

## What would have to change (as of the first trial)

- `house upgrade` passes `--sparse` with the entry's `sparsePaths` (or those Claude Code recorded) to its add, in the run and in every command it prints.
- A sparse user upgrades with the CLI already installed, so 0.34.0 and earlier stay affected. A recommendation should pin a release that has the fix. `house doctor` tells a sparse user on those versions to run the command that fails.
- The README's by-hand path removes the marketplace and runs `claude plugin install --marketplace`, which takes no `--sparse`; a sparse user needs the two-command form.
- Separately from sparse: an add that fails for any reason leaves the edited `ref` in place. Restoring the backup on failure would keep the plugin loaded.

A recommendation would name Claude Code 2.1.284 for `sparsePaths` on git before 2.39 (`research/harness/2026-10-21/changelog-triage.md`); the plugin's own floor is already higher.

## Not tested

- git older than 2.39, older Claude Code versions, Linux.
- PreToolUse, PreSkillShellCommand, PreCompact and InstructionsLoaded firing, which need a model. The installed folders are byte-identical.
- The `/house-rules:doctor` skill itself; the CLI command it runs was.
- Project and local scope, managed settings, auto-update, Codex.
- A committed `extraKnownMarketplaces` entry with `sparsePaths`, including one that disagrees with a teammate's full install. Try it before adopters carry it.
- `marketplace update` picking up new commits on a sparse `github` source; step 2 used a `git` URL.

## Outcome: the fix

`house upgrade` now appends `--sparse` and the entry's `sparsePaths` (or those Claude Code recorded) to its add, and refuses a path that is empty, not a string or starts with `-`. When the add fails after the `ref` was edited and `known_marketplaces.json` does not show the new tag, it restores the settings file from the backup, if the file still holds what the edit wrote. The cases are in `tests/cli-house.test.mjs`, under #1023.

Live, with that CLI run against a pinned sparse install of v0.33.1 in two fresh scratch configs. The release API still answered 403, so both set `HOUSE_RELEASES_FIXTURE`. The failure was forced by giving the upgrade alone an `HTTPS_PROXY` on a closed port, so the real `claude plugin marketplace add` could not clone.

| `house upgrade --apply` | Add succeeds | Add fails |
|---|---|---|
| Exit | 0 | 1 |
| Settings `ref`, recorded `ref` | v0.34.0, v0.34.0 | v0.33.1, v0.33.1 |
| Settings file | edited | same hash as before |
| Installed version | 0.34.0 | 0.33.1 |
| Clone | sparse | sparse |
| Plugin in the next session | 0.34.0, 13 skills, 6 agents | 0.33.1, 13 skills, 5 agents |

Still as the first trial left it: the README's by-hand way to move a pin gives a full clone, a committed `sparsePaths` entry is untested, and the CLI in 0.34.0 and earlier still fails on a sparse install.
