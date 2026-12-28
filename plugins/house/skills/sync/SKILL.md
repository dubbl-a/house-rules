---
name: sync
description: This skill should be used when the user runs "/house-rules:sync", or asks to "sync house", "update vendored rules", "pull the latest house version", or "check managed files for local edits".
disable-model-invocation: true
background: false
---

# House sync

Bring a repo's vendored house files up to date with the installed plugin, without ever discarding a local edit silently. It writes files, so invoke it only through `/house-rules:sync`; a plain question about conventions goes to `/house-rules:conventions`.

The CLI this skill drives:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/house <init|render|check> [--repo <path>] [--apply] [--force-managed <path>]
```

On Codex, where `${CLAUDE_PLUGIN_ROOT}` is unset (confirmed on codex-cli 0.177.4), run `node <that directory>/scripts/house <args>`, where `<that directory>` is the one holding this `skills/` folder.

`--repo` defaults to the current directory. Use only the subcommands this skill names.

## Default path: plan, then apply

Run these in order every time, starting at step 0.

### 0. Check the loaded plugin before touching the repo

Do this before any worktree, branch or render, since a stale plugin writes stale files.

First, is this session running an old copy? Claude Code keeps one directory per installed version next to `${CLAUDE_PLUGIN_ROOT}`, and a session keeps the copy it loaded at start. Read the loaded version from `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`, then list the newest cached version:

```
ls "$(dirname "${CLAUDE_PLUGIN_ROOT}")" | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1
```

If the loaded version is older, stop here: tell the user the plugin was updated but this session still runs the old copy, and offer three ways forward:

- Run `/reload-plugins`, then run `/house-rules:sync` again.
- Restart Claude Code, then run `/house-rules:sync` again.
- Continue now with the newer copy: run every later CLI command in this skill by the full path of the newest cached version's script, `"$(dirname "${CLAUDE_PLUGIN_ROOT}")/<newest version>/scripts/house"`, in place of `${CLAUDE_PLUGIN_ROOT}/scripts/house`. Say plainly that until a reload or restart the session's hooks and skills (including this skill's text) still come from the old copy; only the CLI commands run the new one.

Do not create a worktree or run render until the user picks one.

Otherwise run the doctor and read two of its lines now:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/house doctor --repo <path>
```

- **`latest release ...`.** `(N behind)` means a sync would pin the repo to an old version. Say so, run `house upgrade` (it prints a plan and writes nothing), and offer what its last lines name: `house upgrade --apply` on a pinned install; on an unpinned one, `--apply --pin` or the two commands that keep it unpinned. After an upgrade, tell the user to restart Claude Code and run `/house-rules:sync` again. Stop there unless the user wants to sync to the loaded version anyway. When `house upgrade` refuses, it prints why, and the README's "To move a pin" is the manual path. `not checked` (offline) never blocks.
- **`deep-research fork: ...`.** `STALE (...)` or `not installed` does not block the sync; the sync report, a "nothing to sync" one included, gives it as step 7 says.

### 1. Confirm the repo has adopted house

Read `house.json` at the repo root. If it is missing, this repo was never bootstrapped: stop and tell the user to run `/house-rules:bootstrap` first. Do not treat a missing manifest as "nothing to sync."

Note three values now, before any render: `version` (call it vOLD; `render --apply` overwrites it with the loaded plugin's version, vNEW), `defaultBranch`, and `branchPolicy`.

With `branchPolicy` `pr`, do not write in the main checkout; the PR is step 7b. First run the dry run (the step 2 command, no `--apply`) against the main checkout, so a no-op run leaves no branch behind. If every file plans `unchanged` and the pin in `house.json` matches the loaded plugin's version, report "nothing to sync" and stop: create no branch and no worktree. Otherwise run `git fetch origin`. If the session is already in a worktree, leave it first with ExitWorktree, keeping it, since the tool creates no worktree from inside one it entered; when ExitWorktree says there is nothing to exit, because the session was started in that folder, go on. Then create the worktree with the harness's worktree tool, under the name `house-sync-vNEW`, and run every later step with `--repo <worktree>`. Under the default `worktree.baseRef` it branches from `origin/<defaultBranch>`; with `baseRef` set to `head`, check the worktree's base against `origin/<defaultBranch>` before rendering. Clean it up as step 7b item 4 says, and do not retry a refused or failed worktree command another way.

Only when the tool cannot reach the repo (`--repo` names a different repo than the session's, say) or does not exist (Codex), create the worktree by hand in the main checkout, the first path `git -C <path> worktree list` prints:

```
git -C <main checkout> fetch origin
git -C <main checkout> worktree add .claude/worktrees/house-sync-vNEW -b house-sync-vNEW origin/<defaultBranch>
```

Inside the Bash sandbox on macOS and Linux, `git worktree add` and `git worktree remove` fail read-only, and so does a commit in a worktree the session was not started in or given; there, report it and do not retry the command another way. With any other `branchPolicy`, work in the repo as it stands.

### 2. Plan (dry run)

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/house render --repo <path>
```

With no `--apply`, this only plans. It labels each managed file: `unchanged`, `create`, `update` (clean, to be overwritten), `restore` (missing from disk), or `REFUSE` (locally modified, step 3).

Print the plan before doing anything else, even when every file is clean. Do not apply anything in this step, even for clean or missing files.

### 3. Locally modified: three exits, never a silent choice

A locally modified managed file is not merged (there is no merge mode), not overwritten, and not quietly left alone. Print the diff between the on-disk file and what house would render, then print exactly these three exits, in this order, and stop: while any file is refused, `--apply` writes nothing at all.

1. **Upstream-first.** Open a PR against the house package repo itself (`dubbl-a/house-rules`) carrying the intended change, so the edit becomes the new house rule for everyone instead of a private fork. This is the preferred exit.
2. **Keep it in a file of the repo's own.** Move the difference there (for a rule, a second file under `.claude/rules/` with the same `paths:`), then overwrite the managed file as in exit 3. Where it contradicts a house rule, add an entry with a `why` to `house.json`'s `deviations` and mirror it in the repo's CLAUDE.md `## Deviations from house` section. Use this when the edit is genuinely repo-specific and will never go upstream.
3. **Force the overwrite.** Run:
   ```
   node ${CLAUDE_PLUGIN_ROOT}/scripts/house render --repo <path> --force-managed <path>
   ```
   Repeat the flag once per confirmed file. Use this only when the local edit is confirmed disposable, never as the default because it is fastest. Ask the user to confirm before running it; never pick it unprompted on their behalf.

Do not offer a fourth option and do not turn this into an interactive menu that loops waiting for a choice. State the three exits as the outcome of the run, then let the user (or a later invocation of this skill) act on one.

### 4. Apply

Apply only when the plan refuses nothing. Exit 1 leaves the file refused, so stop there and report it; once a release carries the change, use exit 3. After exit 2 or 3, once the user has confirmed the overwrite, add the same `--force-managed <path>`, one per confirmed file, to this command:

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/house render --repo <path> --apply
```

This writes clean and missing files. Only `--force-managed` overwrites a locally modified file, and only the paths named.

If render printed a `warning: ... is git-ignored` line, stop and fix the ignore rule as that line says before going on.

Render drops a default `paths:` glob that matches no tracked file. After adding files that glob would match, re-render so the rule loads on them.

If render or the checker printed `warning: module `<name>` is not in house.json, but <path> exists here`, do not add the key yourself, whatever the warning says: copy the warning line verbatim into the sync PR body, under a line saying a new module applies to this repo and needs the adopter's choice.

### 4b. Stage what render wrote, by path

```
git add house.json .house/ .claude/rules/house/
```

Add any other path the plan shows render writing or removing (in `AGENTS.md`, `.githooks/` or `scripts/house/`, say) only when the plan lists it, add any file that steps 3, 4, 4c or 6 had you change, and add `.claude/settings.json` only when the plan printed a `-hook` or `-rule` line for it, since git refuses the whole command when any pathspec matches nothing. Never `git add -A`: the checker and CI read `git ls-files`, so an unstaged rendered file goes unchecked, and a blanket add sweeps in whatever else is in the tree.

Render's `Scaffolded` list is not managed, so the `[untracked]` warning cannot see it: review those files, then stage them by path too. A scaffold is offered once per repo, so one that was deleted stays deleted; `render --apply --scaffold` writes any missing scaffold and never overwrites a file that is there.

### 4c. Gitignore tool scratch

Ensure the repo's `.gitignore` contains `.claude/worktrees/` and `.superpowers/`, and, with the data-pipelines module on, `.house/retro-snapshots.json` and `.house/retro-reports/`, appending whichever line is missing.

### 5. Confirm the pin

Confirm `house.json` now carries the loaded plugin version, the `version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`; render wrote it, never hand-edit it. Never read `installed_plugins.json` to check this: it can lag or differ from what is loaded right now.

### 6. Verify with the vendored checker

Run the checker the way CI and `prebuild` will run it, not the plugin's own copy:

```
node .house/check.mjs
```

On a first-time sync, before `.house/check.mjs` has been vendored, use `node ${CLAUDE_PLUGIN_ROOT}/scripts/house check --repo <path>` instead, and note that this is a one-time substitution.

A `[untracked]` warning means step 4b was skipped for that file; stage it and re-run. A `[gitignored]` finding means an ignore rule still swallows a managed file (step 4). A `drift` finding on `CLAUDE.md` "rules table" right after render means a rule's `paths:` changed: copy the globs from the vendored rule's frontmatter into the table in the same sync PR, since render never touches the repo's `CLAUDE.md`.

### 7. Print doctor output

Run the step 0 doctor command again and report its lines as printed, never ones worked out by hand. Each line that needs something done carries its action on the `next:` line under it. What is specific to a sync:

- Include the `latest release ...` line and the `deep-research fork: ...` line in the sync report. When the fork is not `current`, give the `--install` command doctor printed, once. It builds the fork from the loaded plugin, so when the plugin is behind or the session is stale, tell the user to run it only after moving to the new plugin.
- A `pin ... is behind` line after `render --apply` means step 5 failed: stop. A `pin ... is ahead of installed plugin` line means the session loaded an old plugin: stop, and never run `render --apply` against it.
- `npm wiring` missing a script: show the user the `next:` line, do not edit `package.json`.
- `git-ignored house destinations` other than `none`: fix the ignore rule before going on.
- `git-hook floor: NOT armed` and `not rendered here` are fixed by the render this sync just ran or by the next session start; report them rather than blocking.
- `at-adoption steps ...` lines: do not confirm, decline or defer on the person's behalf.

### 7b. Commit, and for `branchPolicy: pr` open the PR

Print the release notes between the old pin and the new one. Without a vOLD (no `version` in `house.json`) there is no range: say so and skip the body.

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/house changes vOLD vNEW
```

It prints the notes as Markdown, one link per release when they are too long for a pull request body, or `release notes not available (...)` when offline. Put its output in the body as it is. If step 4 printed a `module ... is not in house.json` warning, add that line to the body too, as step 4 says.

For `branchPolicy: pr`, from the worktree (a subagent commits, the session pushes and opens the PR, as ORCHESTRATION.md splits it):

1. A subagent stages by path as in step 4b and commits with the subject `house sync vOLD to vNEW` and the `house changes` output as the body (write the subject, a blank line and the output to a file, then `git commit -F <file>`).
2. The session pushes the branch and opens the PR against `defaultBranch` with the same body. Push the worktree's own branch, read with `git -C <worktree> branch --show-current`: the tool's is normally `worktree-house-sync-vNEW`, the hand-made one `house-sync-vNEW`.

   In a session the harness's worktree tool isolated (step 1's default route), run each file-building step and each git or gh command as its own plain call: one `printf` or `cat` append per call, then `git commit -F <file>`, then `git push`, then `gh pr create --body-file <file>`. The harness refuses a grouped command, an `&&` chain or a redirection around git there.
3. Wait with `gh pr checks <n> --watch`. On a red or stuck check, report it instead of merging. In a cloud session, which refuses `gh pr` commands, open the PR, read its checks and merge with the calls in `${CLAUDE_PLUGIN_ROOT}/skills/wrap-up/references/cloud-github.md`, which also covers a remote branch the session cannot delete.
4. Merge only on the user's word. Then clean up, the same way for both routes. Leave a worktree the tool made with ExitWorktree, keeping it. Then from the main checkout run `scripts/house/cleanup-worktree.sh <worktree-path>`, which checks for a merged PR and for ignored files, removes the worktree and both branches, prunes, and pulls; without that script, after checking the merged PR holds its HEAD, remove the worktree, delete the local branch and any remote branch left behind, then `git fetch --prune`. Where the Bash sandbox refuses the removal, give the user the cleanup command to run and name the directory to run it in.

For `branchPolicy: direct`, commit on the current branch with the same subject and body, and push only when the user asks. No worktree and no PR.

### 8. Route what the repo cannot fix upstream, one issue per item

A sync or compliance pass often surfaces findings and warnings only the package can act on: a checker gap, a rule anchor naming a file that does not exist here, a config slot the repo needs and the schema lacks. For each such item, either fix it upstream in the same session (branch and PR against the package repo, the upstream-first exit of step 3) or file ONE issue per actionable item in the package repo, small enough to close with a single change. Never batch them into a multi-item digest issue, which cannot be closed until its slowest item lands. What stays in this repo is only what this repo can fix.

## Escape hatches

- A branch cut before the default branch's sync: render the branch to the new version first, then merge the default branch with `-X ours`. A plain merge brings the other side's `lock.json` against this side's older bodies, and render then refuses those files as locally modified.
