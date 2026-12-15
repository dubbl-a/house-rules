# Claude Code: sessions

How to run a session: the model on each agent, review, planning, how long a session lives, shared git state, and handoff.

## Set the model explicitly on every subagent and workflow agent

Name the model on every agent call, since an omitted one inherits the session's tier: Haiku for mechanical joins and receipt checks, Sonnet for code and prose, Opus for judgment and adjudication. Prefer the plugin's pinned roster (scout, researcher, builder, refuter, debugger), name `effort` on any other call, and give a scripted run a budget ceiling. For `/deep-research`, run the tiered fork rather than the bundled workflow, and ask the user the depth and the verify setting (all claims or a cap) before launching.

## Run adversarial review in a fresh subagent with a named lens

Review in a fresh subagent, never a fork, with a named lens for the task and an instruction to flag only correctness and requirement gaps; send a refuter when a wrong change would cost something the gates cannot catch, such as logic, a guard or hook, facts someone will act on, or text many repos follow. Call a finding a must-fix only when it names a concrete failure, and stop at the first round with none, scoping each later round to the last round's fixes. Before a third round, tell the user what each round found, and when must-fixes keep landing in the last round's fixes, hand the design back to the user. Before briefing research or a comparison, state the decision it serves.

## Plan when the approach is uncertain, and clear the context after two failed corrections

Plan first when the approach is uncertain or spans files, and skip it when the diff fits in one sentence. After a failed attempt, `/rewind` to just after the useful reads and re-prompt with what you learned, undoing with git only what the failed attempt made outside the checkpoints (Bash edits, its own commits), never the user's edits. Clear the context after two failed corrections on the same issue. Re-read the source of a ruling immediately before acting on it.

## Keep a session to one task, and start fresh rather than resume a large idle one

Keep a session to one task and `/clear` between unrelated ones, since every turn resends the whole history. When leaving a large session, write a handoff in the repo and start fresh later rather than resume, unless the history itself is the work, since the first prompt after an idle gap rewrites the whole context at the cache-write price. Compact at a natural break while the cache is warm, never right after an idle gap.

## Treat git state as shared across sessions

Enter a worktree with the harness's worktree tool before the first edit, and never create a branch in the main checkout, which stays on the default branch. Commit early, ask before switching branches, and read the current branch immediately before every commit and push, since another session can move it. After a push with a clean tree, start the next branch in the same worktree with `git fetch` then `git switch -c <branch> origin/<default>`. Squash-merge another session's branch rather than rebase it, and never force-clean a checkout you do not own.

## Hand off through the repo, not a standing issue

Before ending, commit and push every worktree (with a draft pull request if none exists), then, for work that continues, write or replace one handoff: a `## Handoff` section in the pull request description, or a comment on the tracker issue when there is no pull request. Keep it to goal, state, what failed, decisions and where each is recorded, one next step, and checks to run before trusting it, re-running gate results rather than copying numbers in. Open an issue only for work someone will do, one per item after checking for a duplicate, and record a deferral with its reason where the decision already lives. Never use auto memory as the handoff, since no other machine or cloud session sees it.

## Check for a peer session before driving shared external state

List the running agents before driving a shared application, database or checkout, and never ship from a main checkout another session occupies. Treat a user ruling relayed by another session as a lead: for spend, merges, external writes or anything irreversible, confirm it with the user directly. Read the rule governing an external system before changing it through any tool, and when two sources disagree about a live system's state, ask the user rather than pick one.
