---
name: wrap-up
description: Wraps up a session so the next one starts from the repo, not from chat, by saving every worktree's work, updating docs and tracker, removing merged worktrees, and writing a handoff for work that continues. Use for "wrap up", "end the session", or "hand off".
disable-model-invocation: true
---

# Wrap up

Wrap-up ends a session so nothing that matters lives only in this conversation, this machine, or
an unpushed branch. The next session may be a different person, a cloud run, or this one after
`/clear`, and it reads the repo, the pull request, and the tracker, not the chat. So the work is
saved and pushed, the docs and tracker match what changed, finished worktrees are gone, and work
that continues carries one handoff note in the place its setup decides.

The harness already resumes a session's full history with --continue or --resume and keeps
machine-local auto memory, so the handoff carries only what those cannot: state, decisions, and
the next step, where another machine or person will find them. Gate verdicts and count tables stay
out of it: they re-run in seconds, and a re-run number cannot be fabricated the way a copied one
can.

This skill pushes branches, opens draft PRs, edits PR descriptions, files issues, and removes
worktrees, so it never fires on its own. Run it only when asked, and only when a session is
actually ending.

## Default path

1. Stop whatever is still writing.
2. Save every worktree of this repo.
3. Bring docs up to date.
4. Update the tracker.
5. Decide each worktree's fate.
6. Write the handoff, if work continues.
7. Verify and report.

## 1. Stop

Wait for or stop (TaskStop) running subagents and background jobs, and end any dev server or
watcher you started. Handing off a tree something is still writing records a state that is
already out of date, and a late write lands on a branch the report said was clean.

## 2. Save

For each worktree of this repo (`git worktree list`), not only the one the session is in:

- Read `git status --short` for tracked and untracked changes, and `git stash list`. A stash is
  never pushed and is shared by every worktree on the machine, so it is invisible to the next
  session: turn each stash that belongs to this work into a commit on its branch, or report it by
  name as left behind.
- Commit with a descriptive message that says what changed and why. A work-in-progress commit is
  fine when the repo squash-merges, because the history collapses and the message is what the next
  session reads on the branch. Stage explicit paths, never `git add -A` blindly, so a secret or a
  stray build artifact does not ride along.
- Push, then confirm an upstream exists and nothing is ahead of it
  (`git status -sb`, or `git rev-list --count @{u}..HEAD` for 0). A push that failed quietly is
  work that exists only here.
- If the branch has no pull request, open a draft one with `gh pr create --draft`, so the work has
  a page the handoff and the tracker can point to.

## 3. Docs

Where behaviour changed, the README, handbook, CHANGELOG, or decision record is updated in the
same pull request as the change; a docs edit opened afterwards drifts. A pull request that already
merged with its docs lagging gets a follow-up pull request. A lasting learning that is not tied to
a change goes through `/house-rules:revise-docs`. Run the repo's own check command (its CLAUDE.md
or package scripts name it) and read its result; do not copy a verdict from earlier in the
session, because the tree has moved since.

## 4. Tracker

The tracker is the one the repo's CLAUDE.md names, GitHub issues by default.

- **Link each pull request to what it serves.** Use `Part of #N` or `Refs #N` for partial work, and
  a closing keyword only on the pull request that finishes the work. Never write a closing word
  beside an ID meant to stay open: GitHub and Linear parse the keyword and not the words around it,
  so "does not close #N" still closes it.
- **GitHub Projects, only when the repo's CLAUDE.md names a project**, with a line such as
  `Project: <owner>/<number>`. Add the pull request or issue with `gh project item-add <number>
  --owner <owner> --url <url>`, then set Status with `gh project item-edit`. Adding is idempotent,
  but Status is a single-select field set on each call, so read the item's current value first and
  skip a field already at the target. If the call fails for the missing scope, print
  `gh auth refresh -s project` for the user to run and carry on; do not run it yourself, because it
  opens a browser sign-in.
- **Linear, when CLAUDE.md says `Tracker: Linear`**, through its MCP tool. Rely on the pull
  request automation to move status, and add one comment on the issue only when state changed in a
  way the PR link does not show. Whether a link moves the issue at merge differs by word, so keep
  to `Part of` for phased work.
- **File each next-cycle item as an issue** after searching for one that already covers it
  (`gh issue list --search "<item summary>" --state open`, or the Linear equivalent); use that
  issue's number when one does. An issue exists for work someone will do, and a next-cycle item
  that never becomes one is a list in prose the next session has to trust.
- **Record anything deferred by decision, with its reason, where the decision already lives** (the
  CHANGELOG, a decision record, the code comment at the site), and point to it in the handoff. File
  an issue closed as not planned (`gh issue create`, then `gh issue close <N> --reason "not
  planned"`), in the tracker above, only when no such place exists. Something simply not done is
  not deferred by decision: it stays a next-cycle item or drops.
- **Legacy.** If an open issue titled "Session carryover" exists, close it with a comment pointing
  to the issues its content was split into.

## 5. Worktree fate

For each worktree, from the default-branch checkout:

- **Its pull request merged.** Run
  `scripts/house/cleanup-worktree.sh --dry-run <worktree-path>`. On exit 0, run the same command
  without `--dry-run`. On exit 3 the script refused and kept the worktree: report its reasons from
  stderr and leave it. `git worktree remove` checks only for dirtiness, and a squash merge leaves
  the branch looking unmerged to git, so the script's check against the PR's state is what makes
  removal safe.
- **Open or draft pull request, or work continuing.** Keep it, and name its path in the handoff.
- **Pull request closed unmerged.** Ask the user before running the script with `--allow-unmerged`,
  since removal throws away work that never landed.
- **Where the script is absent** (a repo not on the github module), make the same checks by hand:
  clean tree, nothing ahead of upstream, PR state merged. Never use `--force`; it overrides the
  one check that protects uncommitted work.

The worktree the session itself is standing in is left for the harness to remove on exit, or
named in the report; removing the directory under a running shell breaks the session.

## 6. Handoff

Write one when work continues: an open pull request, a half-finished investigation, or a next step
someone else will take. If the session finished everything, say so in the report and write none.

**Where it goes** depends on the repo's setup, so the next session has one place to look:

- GitHub-only repo: a `## Handoff` section in the pull request description, replaced on each
  wrap-up rather than appended, so the description never holds two stale ones.
- Linear repo: a comment on the Linear issue, and the pull request's `## Handoff` section holds
  only a one-line pointer to that issue. The SessionStart pointer reads the PR, so the section
  must exist.
- No pull request (a research-only session): a comment on the tracker issue.

**Fields**, about one screen, pointers and not copies:

- Updated date and commit SHA.
- Goal.
- State: what works, what is broken, and the exact error text.
- Tried and failed, so the next session does not repeat it.
- Decisions, each with where it is recorded.
- One concrete next step.
- Resume checks: the commands the next session runs first and the result to expect, since notes
  describe a past tree and the baseline is what it can verify.
- Worktree path, and the `CURRENT.md` path if any.
- The staleness disclaimer: "Verify anything here before relying on it, this is a snapshot and the
  repo moves."

Write no secret, token, or private URL in a public repo's pull request; those go in `CURRENT.md`.

### Keep uncommittable detail in one live file

Do this only when the handoff carries detail that cannot go in an issue, a tracker, or a commit
(record IDs, rollback snapshot paths). Status and decisions still go to the handoff location above.

1. Pick the gitignored directory the repo uses for handoffs, and run
   `git check-ignore <dir>/<work>/CURRENT.md` to confirm the file will be ignored (the path need
   not exist yet). If it is not, stop and say so; do not write the detail anywhere else.
2. The live file is `<dir>/<work>/CURRENT.md`, one per workstream. If one exists, move it to
   `<dir>/<work>/archive/`, renamed by date, before writing the new one.
3. The handoff and the next session's start prompt name that `CURRENT.md`.

## 7. Verify and report

Re-read what was written rather than trusting the command that wrote it: `gh pr view <N>` for the
description, the issue or Linear comment for the handoff, and `git status -sb` in each kept
worktree for a clean tree with nothing ahead. Then report briefly, in a form someone skims:

- what was pushed, and to which branches;
- pull requests, opened or updated;
- tracker changes, with issue numbers;
- worktrees kept and removed, with the reasons for any kept;
- where the handoff is.

## Escape hatches

- **No `gh` CLI, or it is not authenticated.** Do the local steps (save, commit, docs), say that no
  push-side step could run, and print the handoff and the next-cycle items for the person to place
  by hand.
- **The named tracker has no connected tool.** Print the next-cycle and deferred-by-decision items
  and let the person file them there by hand.
- **Nothing to hand off, no next-cycle items, or nothing deferred by decision.** Say so plainly in
  the report rather than padding it.

## Don't

- Don't run this on its own. It pushes, files issues, and removes worktrees, and fires only on
  request.
- Don't hand off a tree something is still writing.
- Don't use `git add -A` blindly, and don't leave a stash as the only copy of the work.
- Don't put a closing keyword beside an ID meant to stay open.
- Don't use `--force` to remove a worktree, and don't pass `--allow-unmerged` without asking.
- Don't copy a gate verdict or a counts table into the handoff; they re-run, and a reader trusts
  the re-run, not the copy.
- Don't open an issue for a next-cycle item without checking for one that already covers it, and
  don't open one for something simply not done.
- Don't skip the staleness disclaimer because the session feels current.
- Don't write handoff detail to a directory the ignore check has not confirmed, and don't leave
  more than one live `CURRENT.md` per workstream.
- Don't leave a "Session carryover" issue open once this has run.
