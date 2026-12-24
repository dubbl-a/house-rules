---
name: wrap-up
description: Wraps up a session so the next one starts from the repo, not from chat, by saving every worktree's work, updating docs and tracker, merging a finished pull request when the owner says so, removing merged worktrees, and writing a handoff for work that continues. Use for "wrap up", "wrap up and merge", "end the session", or "hand off".
disable-model-invocation: true
background: false
---

# Wrap up

Wrap-up ends a session so nothing that matters lives only in this conversation, this machine, or
an unpushed branch. The next session may be a different person, a cloud run, or this one after
`/clear`, and it reads the repo, the pull request, and the tracker, not the chat. So the work is
saved and pushed, the docs and tracker match what changed, finished worktrees are gone, and work
that continues carries one handoff note in the place its setup decides.

The handoff stands alone for a fresh session after `/clear`, which is the normal next start: a
large idle session resumed with --continue or --resume pays to rewrite its whole history into the
cache and carries its failed approaches with it. Resume is the exception, for picking up mid-step
on the same machine within the cache lifetime. So the handoff carries what a fresh session cannot
get from the repo or machine-local auto memory: state, findings, what was tried and failed,
decisions, and the next step, where another
machine or person will find them. Gate verdicts and count tables stay out of it when they re-run in
seconds, and a re-run number cannot be fabricated the way a copied one can; what is costly to
re-derive goes in Findings.

This skill pushes branches, opens draft PRs, edits PR descriptions, files issues, merges, and
removes worktrees, so it never fires on its own. Run it only when asked, and only when a session is
actually ending. A plain "wrap up" never merges on its own; "wrap up and merge" is the owner's
word to merge, per the rules below.

## Repo settings and extension

A repo shapes this skill with lines in its CLAUDE.md, beside `Tracker:` and `Project:`.
`Tracker: Linear` puts all tracked work in Linear, and `Tracker: GitHub, larger projects in Linear`
only the larger projects. A `Tracker:` line may sit in the user's own CLAUDE.md instead, and the
repo's wins.

- `Handoff: CURRENT.md` keeps the whole handoff in the live file (step 9).
- `Merge: explicit` never offers a merge on a plain "wrap up" (step 5).

A repo may also have `.claude/wrap-up.md`, read if present. Its steps run at three fixed points:
before the merge decision (step 5), after the tracker update (step 7), and at the end, after the
step 10 report is drafted. They add to the house steps and never override them: where one conflicts
with a house safety step (a merge without the owner's word, a red or stuck check, the release
question, `--force`, `--allow-unmerged`, `--delete-ignored`, the delete-branch rule), the house step wins and the report says so. A setting
stays a CLAUDE.md line, not a line in that file.

## Default path

Read-only first: a session that wrote nothing (no file edits, commits, pushes, PRs, tracker writes,
handoff edits or other external writes) and has nothing still running says so in one line and
stops. Check, do not recall, since after a compaction the session may not remember its writes:
the skip applies only when every worktree in `git worktree list` has an empty
`git status --short` and no commits ahead of `origin/<default>` (`git log origin/<default>..HEAD`,
run in each),
no open pull request exists from any of their branches (`gh pr list --head <branch>`), none by
this user merged since the session began (`gh pr list --state merged --author @me --search
"merged:>=<date>"`, the earlier date when unsure, since a merged and cleaned-up branch leaves no
worktree trace), and nothing is running. Any check that fails or cannot run means the full path below; passing them
does not prove the session wrote nothing, so a write the session does remember also runs it.

1. Wait for whatever is still writing (stop it only on the owner's yes).
2. Save and push every worktree of this repo.
3. Finish the docs inside the pull request, and sort the session's lessons.
4. Set the tracker links before any merge.
5. Decide whether to merge.
6. On yes, mark ready, wait for green, merge.
7. Update the tracker after the merge.
8. Clean up worktrees from the main checkout.
9. Write the handoff, only for work still continuing.
10. Verify, report, and name the session.

## 1. Stop

Wait for this session's running subagents and background jobs to report, and end any dev
server or watcher you started. Handing off a tree something is still writing records a state
that is already out of date, and a late write lands on a branch the report said was clean.

Wrap-up never cuts an agent off on its own: a stopped agent sends no final report, and its tree
may be half-edited. When one is still running and would hold the wrap-up up, ask the owner
whether to keep waiting or stop it. Only on a yes, stop it (TaskStop), and say in the handoff
that its tree may be half-edited and its tests must be rerun. Never stop or message another
session's agents, and never end the session itself; the owner closes it.

## 2. Save and push

For each worktree this session created or worked in, not only the one it is standing in (read
`git worktree list`, then keep the ones this session's work touched). Another live session or
builder may be writing in its own worktree (`.claude/worktrees/agent-*` is the usual place), and
committing and pushing its half-written tree would publish work its owner has not finished: report
any other dirty worktree by path and leave it untouched.

- Read `git status --short` for tracked and untracked changes, and `git stash list`. A stash is
  never pushed and is shared by every worktree and session on the machine, so it is invisible to
  the next session: turn each stash that belongs to this work into a commit by running
  `git stash apply <sha>` on the right branch (the sha from `git stash list --format='%H %gs'`),
  then drop it by its re-found `stash@{n}`. Never `git stash pop`, since the stack moves under
  concurrent sessions and a pop can take someone else's entry; report a stash that is not this
  work's by name.
- If the main checkout is dirty on the default branch, move the changes to a new branch in a
  worktree and commit there. Never commit on the default branch: the branch guard refuses it, and
  it publishes unreviewed work.
- Commit with a descriptive message that says what changed and why. A work-in-progress commit is
  fine when the repo squash-merges, because the history collapses and the message is what the next
  session reads on the branch. Stage explicit paths, never `git add -A` blindly, so a secret or a
  stray build artifact does not ride along.
- Push, then confirm an upstream exists and nothing is ahead of it
  (`git status -sb`, or `git rev-list --count @{u}..HEAD` for 0). A push that failed quietly is
  work that exists only here.
- If the branch has no pull request, open a draft one with `gh pr create --draft`, so the work has
  a page the handoff and the tracker can point to.

## 3. Docs and lessons

Finish these inside the pull request, before any merge: a docs edit opened afterwards drifts, and
a merged pull request cannot take it. Where behaviour changed, the README, handbook, CHANGELOG, or
decision record is updated in the same pull request as the change. A pull request that already
merged with its docs lagging gets a follow-up pull request. A lasting learning that is not tied to
a change goes through `/house-rules:revise-docs`.

Lessons come before any merge too, so their edits ride the same pull request (a merge before the
lessons forces a second pull request), and none of them asks the owner anything: approving a list
of lessons costs the owner a round of replies, and every line a rule set gains loads into, and is
paid for by, later sessions that never needed it. Run any end-of-session review a skill used in this session defines, then name the
session's lessons, each with its evidence (the `file:line`, command or message that showed it),
and sort each by the bar in `/house-rules:revise-docs` ("Earn the text first"):

- **A doc update**, a correction or an entry in a doc read on demand that the bar admits, outside
  what house ships: commit it in the pull request.
- **Guidance that clears the bar**: fold it into the rule or skill that covers it, in the pull
  request, with no confirmation step.
- **Text another repo owns or this repo ships**: a correction or guidance for something house
  ships goes upstream as one issue, by the test in `/house-rules:revise-docs` ("Upstream or
  local"), written in general terms with none of this repo's scripts, commands, data, vendors or
  purpose, since that repo is public; in the house-rules repo, a lesson about anything under
  `plugins/house/` becomes one issue there instead of an edit, unless this pull request is already
  changing that text. Either change reaches every repo that takes it, and a vendored file edited
  in place fails the tamper check.
- **Not a lesson**: a defect in code or tooling is a next-cycle item (step 4), filed upstream by
  the same test when it is in something house ships; a personal working preference is auto
  memory's; and live state, deadlines and results belong to the handoff (step 9).
- **Everything else is skipped**, guidance that fails the bar included.

The merge decision covers these commits like any other; a lesson never holds a merge or asks its
own question. The report names each doc update and guidance edit, each issue filed, and the
skipped lessons in one line.

Then push, run the repo's own check command (its CLAUDE.md or package scripts name it) and read
its result; do not copy a verdict from earlier in the session, because the tree has moved since.

## 4. Tracker, before the merge

The tracker is the one the `Tracker:` line names, GitHub issues by default. A closing keyword is
parsed when the merge lands, so the words must be right before it, not fixed after.

- **Link each pull request to what it serves, in its title and body.** Use `Part of #N` or
  `Refs #N` for partial work, and a closing keyword only on the pull request that finishes its
  issue. Never write a closing word beside an ID meant to stay open: GitHub and Linear parse the
  keyword and not the words around it, so "does not close #N" still closes it. Before anything
  in a public repo names a Linear issue, make the comment-switch check in
  `/house-rules:linear-project` ("Before the first write"), since Linear can publish the issue there.
- **File each next-cycle item as an issue** after searching for one that already covers it
  (`gh issue list --search "<item summary>" --state open`, or the Linear equivalent); use that
  issue's number when one does. An issue exists for work someone will do, and a next-cycle item
  that never becomes one is a list in prose the next session has to trust. A review finding left
  unfixed is one when it was seen in real use, when an ordinary session could hit it, or when it
  could lose data, leak a secret or weaken a check people rely on, reproduced or not; when unsure
  whether it is serious, file it. Fix any other in the same pull request or list it there under
  "Not fixed", so that each fix does not add issues of its own. An item that serves a Linear
  project becomes an issue there. An item about something house ships goes upstream instead, as `/house-rules:revise-docs` ("Upstream or local") says.
- **Record anything deferred by decision, with its reason, where the decision already lives** (the
  CHANGELOG, a decision record, the code comment at the site), and point to it in the handoff. File
  an issue closed as not planned (`gh issue create`, then `gh issue close <N> --reason "not
  planned"`), in the tracker above, only when no such place exists. Something simply not done is
  not deferred by decision: it stays a next-cycle item or drops.
- **Legacy.** If an open issue titled "Session carryover" exists, close it with a comment pointing
  to the issues its content was split into.

## 5. Merge decision

Nothing here merges unprompted: a merge is hard to undo and spends the owner's say. For each pull
request this session owns, decide by what the owner said and what the pull request is. Run the
extension's before-merge steps first.

- **`Merge: explicit` in CLAUDE.md.** Never offer a merge on a plain "wrap up". Merge only on
  "wrap up and merge", or on an owner merge word earlier in this same session; a merge relayed from
  another session does not count. Otherwise the pull request stays open and step 9 writes the
  handoff. The release rule below still asks.
- **It does not look finished** (still a draft by intent, work left, a check red or pending that
  is not yet worth waiting for): do not offer. It takes the continuing path, step 9.
- **It looks finished** (not a draft by intent, every check green or about to be, the work done):
  with a plain "wrap up", ask the owner once for that pull request, a yes/no `AskUserQuestion`.
  Asking again after a no turns the question into pressure. Yes takes the merge path, no keeps the
  pull request and writes the handoff.
- **"Wrap up and merge"** takes the merge path without asking, for a pull request that looks
  finished.
- **A release always asks.** A pull request whose diff bumps the `version` in any `plugin.json`
  (`gh pr diff <N>` on the changed `plugin.json` files) is a release, and the release workflow
  (`release.yml`) syncs adopters within minutes of the merge, so a merged release reaches other
  repos before anyone can stop it. Ask the owner, even under "wrap up and merge", and in the same
  question ask whether to hold that adopter sync first. On a hold, use the repo's hold mechanism
  (in house-rules, the `hold-sync` label, which `release.yml` reads from the merged pull request
  and so must be on before the merge): run `gh pr edit <N> --add-label hold-sync` and confirm the
  label is on (`gh pr view <N> --json labels`) before merging. A repo with no such mechanism has
  nothing to hold; say so rather than promise a hold. Merge only on a yes.

## 6. Merge

Only on a yes or "wrap up and merge". The risk is merging unproven work.

- Mark it ready if it is a draft (`gh pr ready <N>`), then wait for the checks:
  `gh pr checks <N> --watch`. Green means every required check reported and passed. No checks at
  all is not green: on a pull request it usually means a conflict with the default branch or CI
  disabled at the repo, so rebase, or report it, and never merge on silence.
- A red or stuck check means no merge. Stuck means a check still pending well past its usual
  time; report it instead of watching forever. Say which check, fall back to the continuing path
  (step 9), and record the failure, with its exact error, in the handoff. Do not retry the merge,
  bypass the check, or merge past it.
- Merge with the repo's method (house squash-merges), and never pass a delete-branch flag from the
  worktree holding the branch: the branch is pinned there, and the flag fails noisily. The rules
  "Classify a merged branch by its PR state, and never delete it from its own worktree" and "Close an
  issue only on purpose, and only on claims you checked" in the github rule file govern this step.
- Confirm the pull request's state is merged (`gh pr view <N> --json state`) before treating it as
  done. If the merge looked to fail locally, check the state before retrying, since it may have
  landed.

## 7. Tracker, after the merge

- **Check what the merge closed.** List the issues the pull request referenced and confirm each is
  in the state intended: the finishing one closed, every `Part of` and `Refs` one still open. An
  unintended close reads as done to every later reader, so reopen it with a comment saying why.
- **GitHub Projects, only when the repo's CLAUDE.md names a project**, with a line such as
  `Project: <owner>/<number>`. Add the pull request or issue with `gh project item-add <number>
  --owner <owner> --url <url>`, then set Status with `gh project item-edit`. Adding is idempotent,
  but Status is a single-select field set on each call, so read the item's current value first and
  skip a field already at the target. If the call fails for the missing scope, print
  `gh auth refresh -s project` for the user to run and carry on; do not run it yourself, because it
  opens a browser sign-in. The same applies on the continuing path for work still open.
- **Linear, for any Linear issue the session's work belongs to**, through its MCP tool. Rely on the
  pull request automation to move status, then read it back: where the pull request was not linked
  or the status did not move, set it yourself to match the work, since the issues it blocks wait on
  it. Add one comment on the issue only when state changed in a way the PR link does not show. Whether a link moves the issue at merge differs by word, so
  keep to `Part of` for phased work. Cancelling an issue or marking it duplicate closes its open
  linked pull requests, so read them first and ask before doing either. For an issue in a project,
  keep the project's status and update as `/house-rules:linear-project` ("Keep it true") says.

Then run the extension's after-tracker steps.

## 8. Worktree cleanup

Run from the main checkout, which stays on the default branch for reading, merging, and cleanup.
For each worktree this session created or worked in (another session's worktree is its owner's to
remove):

- **Its pull request merged.** The session must leave a worktree before it is removed: if it is
  standing in this one, leave it with ExitWorktree, or name its path in the report for the harness
  to remove on exit, because removing the directory under a running shell breaks the session. Then
  run `scripts/house/cleanup-worktree.sh <worktree-path>` once. It first brings the main checkout
  up to origin (so the current copy of the script runs), then removes the worktree, the local
  branch, and the remote branch, then prunes the deleted remote ref. Exit 3 means it refused and
  left the worktree and branches untouched: report its reasons from stderr and leave the
  worktree. It refuses before it removes, so a dry run adds a step and no safety. It also
  refuses (exit 3) on an ignored file or directory that exists nowhere else, such as a
  `RESUME.md` or a drafts folder, and lists each one; rebuildable output (`node_modules/`,
  `dist/`, plus any exact name listed in `worktreeRebuildableFolders`, matched like those against a folder or file's last path segment) and a copy byte-identical to the main checkout's file (`.env`) do not count. Ask the
  owner before passing `--delete-ignored`, which deletes what it lists, the same as for
  `--allow-unmerged`.
  `git worktree remove` checks only for dirtiness, and a squash merge leaves the branch looking
  unmerged to git, so the script's check against the PR's state is what makes removal safe.
- **Merged, but the owner keeps it for continued work.** When the owner says to keep it, or the
  next branch starts there, skip the script: keep the worktree, pull the main checkout
  (`git pull --ff-only`), and name the path in the handoff. The next branch starts in it from
  `origin/<default>` per the worktree rule.
- **Open or draft pull request, or work continuing.** Keep it, and name its path in the handoff.
- **Pull request closed unmerged.** Ask the user before running the script with `--allow-unmerged`,
  since removal throws away work that never landed.
- **Where the script is absent** (a repo not on the github module), make the same checks by hand:
  clean tree, nothing ahead of upstream, PR state merged. Never use `--force`; it overrides the
  one check that protects uncommitted work. Then run `git fetch --prune` and `git pull --ff-only`
  in the main checkout, so the next session starts from the merged state.

## 9. Handoff

Write one only for work still continuing: an open pull request (including one the owner declined
to merge, or whose check failed), a half-finished investigation, or a next step someone else will
take. A merged and finished pull request needs none; say so in the report.

**Where it goes** depends on the repo's setup, so the next session has one place to look:

- `Handoff: CURRENT.md` in the repo's CLAUDE.md: the whole handoff, every field below, goes in the
  gitignored live file (see "Keep uncommittable detail in one live file"), with no tracker comment
  and no PR `## Handoff` section. The SessionStart handoff pointer names a non-empty gitignored
  `CURRENT.md` in the main checkout to a new session, the three newest when there are more.
- Work tracked on GitHub: a `## Handoff` section in the pull request description, replaced on each
  wrap-up rather than appended, so the description never holds two stale ones.
- Work tracked by a Linear issue: a comment on that issue, and the pull request's `## Handoff`
  section holds only a one-line pointer to it, such as `Full handoff: part of ENG-123`. Never write
  `Linear issue ENG-123` there: Linear reads that phrase as a closing word and finishes the issue at
  merge. In a public repo whose comment switch is unconfirmed, the pointer says only that the
  handoff is in Linear, with no ID or link, and the report gives the ID. The SessionStart pointer
  reads the PR, so the section must exist.
- No pull request (a research-only session): a comment on the tracker issue, whose first line is
  `## Handoff`. The SessionStart pointer finds a GitHub issue comment of yours by that heading, in
  the last three comments of the twenty most recently updated open issues, so post it on the issue
  and keep it among the newest. A later comment of yours on that issue retires it, so a session
  that picks the work up comments as it goes and clears the pointer.

**Fields**, about one screen, pointers and not copies:

- Updated date and commit SHA.
- Goal.
- State: what works, what is broken, and the exact error text (including a failed check).
- Tried and failed, so the next session does not repeat it.
- Decisions, each with where it is recorded.
- Findings: facts the work established that a re-run would not cheaply reproduce, each with its
  source (`file:line`, URL, or the command that showed it).
- One concrete next step.
- Resume checks: the commands the next session runs first and the result to expect, since notes
  describe a past tree and the baseline is what it can verify.
- Worktree path, and the `CURRENT.md` path if any. In a public repo give the worktree path
  relative to the repo (such as `.claude/worktrees/<name>`), never an absolute home path.
- The staleness disclaimer: "Verify anything here before relying on it, this is a snapshot and the
  repo moves."

When this session's context began from a compaction summary, say so in the handoff. Check State
and each recorded Decision against the repo, the pull request, and the tracker before writing
them, since a summary keeps the gist and drops exact values. Carry Tried and failed and the Findings
field forward from the summary, which may be the only place they survive, and mark them as
from the summary. A wrap-up before a planned break beats letting auto-compact summarize.

Write no secret, token, or private URL in any public surface, whether a pull request, an issue, or
a tracker comment, since the comment handoff is as public as the description; those go in
`CURRENT.md`. Write no closing keyword beside an issue ID anywhere in the handoff: the platform
parses it on merge whatever the sentence around it says, so refer to an issue as "see #N" or
`Part of #N`.

### Keep uncommittable detail in one live file

Do this under `Handoff: CURRENT.md`, or when the handoff carries detail that cannot go in an issue,
a tracker, or a commit (record IDs, rollback snapshot paths). Without the setting, status and
decisions still go to the handoff location above.

1. Pick the gitignored directory the repo uses for handoffs, and run
   `git check-ignore <dir>/<work>/CURRENT.md` to confirm the file will be ignored (the path need
   not exist yet). If it is not, stop and say so; do not write the detail anywhere else. Under
   `Handoff: CURRENT.md`, print the handoff in the report instead, for the owner to place.
   The directory is in the main checkout, never inside a worktree: a file written under
   `.claude/worktrees/` is invisible to the next session started in the main checkout, and the
   archive step would miss the live file there. A worktree-isolated session cannot write there,
   so leave the worktree first (keep it), then run the ignore check and write from the main
   checkout. If it cannot leave, print the handoff in the report for the owner to place.
2. The live file is `<dir>/<work>/CURRENT.md`, one per workstream. If one exists, move it to
   `<dir>/<work>/archive/`, renamed by date, before writing the new one.
3. The handoff and the next session's start prompt name that `CURRENT.md`.

## 10. Verify, report, and name the session

Re-read what was written rather than trusting the command that wrote it: `gh pr view <N>` for the
state and the description, the issue, Linear comment or `CURRENT.md` for the handoff, and
`git status -sb` in each kept worktree for a clean tree with nothing ahead. Then report briefly, in
a form someone skims:

- what was pushed, and to which branches;
- pull requests, opened, updated, or merged, and any merge declined or blocked with why;
- tracker changes, with issue numbers;
- worktrees kept and removed, with the reasons for any kept;
- where the handoff is.

On the continuing path, end the report with a **To continue** section, so the owner need not ask:

1. When: the earliest point the next step can run, if it waits on something outside the session, and
   anything the owner must do meanwhile to make a pending check possible.
2. Where: the command that starts a fresh session in the kept worktree (or the main checkout), alone
   in a fenced block.
3. What to say: a start prompt to paste, alone in its own fenced block. It points at the handoff,
   names the next step and what done means, and does not restate the handoff.
4. How it closes: the owner's word that finishes the work, and what to do if a pending item has
   still not happened by then.

The merge path and the read-only stop skip it.

With the report drafted and verified, run the extension's end steps.

Then name the session. A session keeps the name of its first prompt, which rarely describes how it
ended, and the name is what the owner sees in the resume list. So propose a short name that fits
the work the session actually did: what changed or was decided, such as the outcome of its pull
request or issue. Put `/rename <name>` on the clipboard with the platform's tool (`pbcopy` on
macOS, `wl-copy` or `xclip -selection clipboard` on Linux, `clip.exe` on Windows or WSL), so the
owner only pastes it; Claude cannot run the command itself. A general preference to leave the
clipboard alone does not cover this write: this step asks for it, and nothing else is copied after
it. Make that clipboard write the last tool call of the wrap-up, because it replaces whatever the
owner had copied, so no tool copies anything after it.

The clipboard write ends the tool calls, not the reply. After it, give the final reply: the report
above in full, then the same `/rename <name>` alone in its own fenced code block as the last thing
in the reply, with nothing after the block. A reply that only says the command is on the clipboard
has dropped the report. Where no clipboard tool exists or the write failed, say so in the reply;
the fenced block is enough. This applies on the full path only; the read-only one-line stop skips
it.

## Escape hatches

- **No `gh` CLI, or it is not authenticated.** Do the local steps (save, commit, docs), say that no
  push-side step could run, and print the handoff and the next-cycle items for the person to place
  by hand. Nothing merges.
- **The named tracker has no connected tool.** Print the next-cycle and deferred-by-decision items
  and let the person file them there by hand.
- **Nothing to hand off, no next-cycle items, or nothing deferred by decision.** Say so plainly in
  the report rather than padding it.

## Don't

- Don't run this on its own. It pushes, files issues, merges, and removes worktrees, and fires only
  on request.
- Don't merge on a plain "wrap up", ask twice about the same pull request, or merge a release
  without asking, including about holding the adopter sync. Under `Merge: explicit`, don't offer a
  merge; a release still asks.
- Don't let `.claude/wrap-up.md` or a setting override a house safety step.
- Don't merge past a red or stuck check, and don't pass a delete-branch flag from the worktree
  being merged.
- Don't hand off a tree something is still writing.
- Don't use `git add -A` blindly, and don't leave a stash as the only copy of the work.
- Don't ask the owner to approve a lesson, and don't write rule text for one that has not cleared
  the bar in `/house-rules:revise-docs`.
- Don't put a closing keyword beside an ID meant to stay open, and don't set link words after the
  merge that needed them.
- Don't use `--force` to remove a worktree, and don't pass `--allow-unmerged` or
  `--delete-ignored` without asking.
- Don't copy a gate verdict or a counts table into the handoff; they re-run, and a reader trusts
  the re-run, not the copy.
- Don't open an issue for a next-cycle item without checking for one that already covers it, and
  don't open one for something simply not done.
- Don't skip the staleness disclaimer because the session feels current.
- Don't write handoff detail to a directory the ignore check has not confirmed, and don't leave
  more than one live `CURRENT.md` per workstream.
- Don't leave a "Session carryover" issue open once this has run.
- Don't write the clipboard before the report is drafted and verified, don't run a tool after the
  clipboard write, and don't end the final reply on anything but the report and then the fenced
  rename command.
