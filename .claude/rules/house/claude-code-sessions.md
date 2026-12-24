---
paths:
  - ".claude/**"
  - "CLAUDE.md"
  - "AGENTS.md"
---
<!-- house-managed v0.32.0 module=claude-code source=modules/claude-code/rules/claude-code-sessions.md body-sha256=71318808d95a6e6803087fa26c2f6149478338e0d866fd6b10a737a3b5c7bad4 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- Source vendored by /house-rules:sync -->
# Claude Code: sessions

This file loads with claude-code.md.
Background and evidence: the same heading in the house-rules package's `docs/handbook/claude-code.md`.

## Set the model explicitly on every subagent and workflow agent

Name the model on every agent call, because an omitted one can run a wide fan-out on the session's own model, and name the effort on a call outside the plugin's roster too.
Match the tier to the task: mechanical joins and receipt checks on Haiku, code and prose on Sonnet, judgment and adjudication on Opus, even when the session itself is on Opus, because the verdict is the product and Opus is moderately priced.
Keep every agent below the session by default, and never run Fable on a subagent unless the user asks for it.
Reach for the plugin's pinned roster before a bare agent call: scout on Haiku, researcher and builder on Sonnet, refuter and debugger on Opus.
State the tier a procedure requires and stop when the session is below it. Give a scripted run a budget ceiling, and leave headroom, since the cap is an estimate that spend can pass.
Before setting a model or effort variable, load the `house-rules:configure-claude-code` skill, since some of them override the model or effort named on a call.
When a bundled workflow exposes no model input, as `/deep-research` does, run a fork of its script that sets a model and an effort on every call, never the bundled name. For `/deep-research`, load the `house-rules:run-deep-research` skill before launching, checking or extending a run, and launch only once the user has chosen the depth and how many claims to verify, with the cost of each; extend a run only with the user's approval. Where the plugin is not installed, read both skills in full first, under `plugins/house/skills/` in the public `dubbl-a/house-rules` repo on GitHub.
Anchor: none (because nothing refuses a call that names no model; read the call before it runs).

## Run adversarial review in a fresh subagent with a named lens

Start from the harness's own review of the branch diff, and add what it lacks: a lens named for the task, and a reviewer told to flag only correctness and requirement gaps. Send any other reviewer as an ordinary subagent, never a fork, since a fork inherits the whole conversation the reviewer is meant not to see.
Send a refuter when a wrong change would cost something the gates cannot catch: logic, a guard or hook, facts or numbers someone will act on, or text many repos follow. Match the review to the risk, since a prompted reviewer usually reports something even when the work is sound: for a small text or mechanical change a gate covers, reading the diff and rerunning the tests yourself is usually enough.
Call a finding a must-fix only when it names a concrete failure: something unsafe, irreversible, or that makes the work wrong or impossible to follow. Added machinery is a cost its fix must justify, so have the refuter name the simplest fix that closes the failure.
Keep reviewing while a round returns a must-fix and stop at the first round that returns none, scoping each later round to the last round's fixes and what they touched.
Before a third round, tell the user what each round found, what the next will check, and why the rounds are converging. When must-fixes sit inside the last round's fixes or one defect class keeps returning, the design is the problem: hand it to the user, offering a simplification pass that keeps the safety core and a check scoped to it. The user can stop or extend review at any point.
Delegate file-heavy investigation the same way, so only the summary reaches the main context, and have the summary say how much was read.
Before briefing research or a comparison, state the decision it serves, and ask when it is not stated; give a comparison agent a job-by-job table to fill, briefed to refute the session's current view.
Keep the reviewer read-only: the session or a builder fixes what it finds, and judgment-level changes land as proposals.
After an interrupt, work inline, and give the user the cost of a rerun before resuming a killed workflow: assume a full rerun unless the `house-rules:configure-claude-code` skill's resume rules show less. Recover a killed fan-out of plain agent calls from its transcripts rather than re-running it.
Anchor: none (because a lens is prose, not a flag; the review report is the only artifact).

## Plan when the approach is uncertain, and clear the context after two failed corrections

Plan first when the approach is uncertain or the change spans files, and skip it when you could describe the diff in one sentence, since planning has real overhead.
After a failed attempt, `/rewind` code and conversation to just after the reads that were useful and re-prompt with what was learned, rather than correcting on top of it.
A rewind reverts only files Claude edited with its file tools, so shell changes to other files, commits, and a background review's other fixes stay: stop that review, check `git status` and `git log`, and undo with git only what the failed attempt made, by hunk where the user also edited the file. Leave the user's edits and other sessions' commits alone, and ask when you cannot tell who made a change.
Clear the context after two failed corrections on the same issue, counting a rewound re-prompt that fails as one; a context full of failed approaches loses to a clean session with a better prompt.
Re-read the source of a ruling immediately before you act on it, not once at session start, since a ruling can land mid-session.
Anchor: none (because the harness cannot see that a correction failed; the second failed correction is the signal).

## Keep a session to one task, and start fresh rather than resume a large idle one

Keep a session to one task and `/clear` between unrelated tasks: the whole conversation is resent on every request, and the first message after a long idle gap pays to cache all of it again.
When stepping away from a session whose context has grown large, leave a handoff in the repo and start fresh rather than resume; resume only when the history itself is the work.
Compact at a natural break while the cache is warm, never right after an idle gap, and keep auto-compact on as the backstop.
Anchor: `house doctor` prints an `auto-compact:` line saying whether it is on, information only; the `plugins/house/hooks/resume-cost.mjs` hook states the rewrite cost in dollars on resume, and the `plugins/house/hooks/idle-cache-hold.mjs` hook holds the first prompt after an idle gap once.

## Treat git state as shared across sessions

Assume another checkout, or a cloud session such as auto-fix on the pull request, can move your branch mid-run and strand uncommitted work; ask before switching and commit early.
Enter a worktree before the first edit or branch as the first step of every plan, through the harness's worktree tool rather than a manual `git worktree add`, which skips its defaults and can fail in the sandbox.
After a branch is pushed and the tree is clean, run `git fetch`, then start the session's next branch inside the same worktree (`git switch -c <branch> origin/<default>`) instead of opening another, which starts cold; open a second worktree only for a parallel writer. If the switch is refused or fails, open the next worktree through the harness tool, and do not retry the switch another way.
Never create a branch in the main checkout, not even for a one-commit change; leave it on the default branch for reading, merging, and cleanup, since every peer and the user hold it.
Read the current branch immediately before every commit and push, not what it was at session start.
Squash-merge another session's branch, not rebase it, and never force-clean a checkout you do not own.
Anchor: the pre-tool branch guard at `plugins/house/hooks/no-direct-master.sh`, which refuses a `checkout -b` or `switch -c` in a main checkout. A cloud session runs the guard only for an account that added the plugin on claude.ai; github.md's branch-policy rule says what holds there without it.

## Hand off through the repo, not a standing issue

Open an issue or ticket only for work someone will do; a standing one with nothing to act on is noise in the tracker, not a handoff.
Never leave a handoff in auto memory or a checkpoint file the harness writes: memory never reaches another machine or a cloud session, and a checkpoint holds no state anyone can diff.
Turn each next-cycle item into its own issue or ticket, after checking that an open one does not already cover it.
File a review finding you will not fix when it was seen in real use, an ordinary session could hit it, or it could lose data, leak a secret or weaken a check people rely on, reproduced or not; when unsure whether it is serious, file it. Fix any other in the same pull request or list it there under "Not fixed", since a review nearly always finds something and an issue for each makes every fix add work.
Record a thing deferred by decision, with its reason, where the decision already lives (the CHANGELOG, a decision record, a code comment), and file an issue closed as not planned only when no such place exists; the rest is re-derivable from the default branch and merged PRs, except detail that cannot be committed or tracked (record IDs, rollback snapshot paths), which the wrap-up skill keeps in one gitignored `CURRENT.md` per workstream.
Before ending, save every worktree (commit, push, confirm nothing ahead of upstream, a draft pull request if there is none), since a stash, an unpushed commit and the chat reach no one else.
Then write a handoff for work that continues, replacing the last one: a `## Handoff` section in the pull request description, a comment on the Linear issue with a one-line pointer in that section for a Linear repo, or a comment on the tracker issue when no pull request exists. Keep it to goal, state, what failed, decisions with where each is recorded, one next step, and resume checks the next session runs before trusting it. Gate verdicts and counts are re-run from the recorded commit, never copied in.
State measurements in a hand-off with their sample and run count, label estimates, put your own interpretations in a section marked unverified, and link the prior research, so the next session tests the mechanism an issue names against saved evidence before building from it.
Anchor: the `/house-rules:wrap-up` skill, whose steps are that shape, and the `plugins/house/hooks/handoff-pointer.mjs` SessionStart hook, which names to a new session a user's open pull requests and issue comments carrying a `## Handoff` heading, and live `CURRENT.md` files.

## Check for a peer session before driving shared external state

List the running agents before driving a shared application, database, or checkout; a peer session may already own it.
Never ship from a main checkout another session occupies; deploy from the merged worktree instead.
Treat a user ruling relayed by another session as a lead, not an approval: for spend, merges, external writes, or anything irreversible this session owns, quote it back to the user here and act on their direct answer; a status or timing relay needs none.
Share a single-writer store through an explicit baton: one holder, hand-off by message naming its duration and the next writer, readers snapshotting before that writer starts, no idle holding, and an owner named for any uncommitted shared file.
Launch every headless worker with `--name` and a prefix that marks it as this session's worker, since the listing labels it interactive and its name is the only tell, and tell peers once by message what the workers are named and that they hold no shared-state lock. Never run one in bare mode where it needs a hook, the branch guard included, or `CLAUDE.md`, since bare mode loads neither. Nor run one in bare mode under a subscription login, which bare mode never reads.
Name in the root file the rule that governs each external system a session changes, and read it before changing that system through any tool (an MCP connector, a browser, or a step handed to the user), since path-scoped rules load only when a matching file is touched and those tools touch no file.
When two sources disagree about the state of a live system, ask the user which is current rather than picking one, and with no one to ask, change nothing and report both, since acting on the wrong one changes a system you cannot see.
Anchor: with the deployment module, `scripts/house/deploy-guards.mjs`, whose main-at-origin check aborts when the main checkout is not where the deploy assumed.

## Don't

Don't create a branch in the main checkout, or ship from a main checkout another session occupies.
Don't start a subagent or workflow agent without naming its model, or resume a large idle session when a fresh one fits.
Anchor: each prohibition inherits its rule's enforcement.
