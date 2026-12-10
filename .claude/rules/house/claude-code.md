---
paths:
  - ".claude/**"
  - "CLAUDE.md"
---
<!-- house-managed v0.25.6 module=claude-code source=modules/claude-code/rules/claude-code.md body-sha256=9838779488b500f8e44334df66fd5d977f793dbbf3a83b5260bd2a9e65adc8e2 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
# Claude Code conventions

What belongs in the root file, what belongs in a scoped rule, what belongs in a skill, and what has to be a hook.

## Put only what Claude would get wrong without it in the root file

Ask of every line whether removing it would cause a mistake, and cut the line when the answer is no.
A file layout, a dependency list, or generic craft advice is derivable from the code; a non-guessable command, a differing convention, and an environment quirk are not.
Open the file by naming what to read first and which file wins a conflict, and send personal working preferences and collaboration feedback to auto memory, but an operational fact (credential and scope, schedule, ID, decision, process, system behaviour) to its repo home by PR unless it cannot be committed (see the handoff section), so the file holds rules only.
The harness advises this already but stops at advice and warnings: its checkup proposes cutting derivable content, and its length warning at startup and in status never blocks a long file.
Anchor: `node .house/check.mjs --only=lengths` warns, without failing, when the root file passes the line count in its own `CLAUDE.md` entry in `lengthLimits` or has no such entry.
Receipts: `docs/handbook/claude-code.md#put-only-what-claude-would-get-wrong-without-it-in-the-root-file`

## Keep the auto-memory index to hooks, and hold it under its cap

Write one line per memory as the cue to open the file, not the fact itself, since the index loads every session while the topic file loads only on demand.
Move any fact the index is the only copy of into its topic file before shortening the line; a trim that loses the fact is worse than the long line it replaced.
The harness reminds Claude to shorten the index after a write that nears its load ceiling and returns an error on one that passes it; treat that as the floor and add what it cannot see.
Keep the newer cue when a later memory supersedes an earlier one, and let the older topic file record the hand-off so the index never carries two answers.
Run `house-rules:trim-memory` when the harness's shorten reminder or the checker warning appears.
Treat the documented load ceiling as a cliff rather than a budget, because everything past it is dropped on the next load and no session says so.
Anchor: `node .house/check.mjs --only=lengths` warns, and never fails, when the index nears either load ceiling or carries a line too long to be a cue, and stays silent where no memory index exists.
Receipts: `docs/handbook/claude-code.md#keep-the-auto-memory-index-to-hooks-and-hold-it-under-its-cap`

## Give a domain rule a paths list, and never leave a rule file unscoped

Scope every domain rule with `paths:` so a session that never touches the domain never pays for it.
A rule file with no `paths:` is not unscoped, it is always-on at root-file priority, so if it belongs in every session move it into the root file instead.
Confirm the scoping defers loading before you count on it, by reading `/context all` yourself and checking that it does not list the rule at launch, since frontmatter that does not parse loads the rule as if it had no `paths:`; tell the reader to grep the rules directory when no matching file is open.
Remember a scoped rule is summarized away at compaction and returns only when a matching file is read, written, or edited again, so a rule that must survive compaction belongs in the root file.
Anchor: check.mjs `drift` validates every rule file's `paths:` first segment against the tree, and `coload` caps the summed budget of the rules that match any one path.
Receipts: `docs/handbook/claude-code.md#give-a-domain-rule-a-paths-list-and-never-leave-a-rule-file-unscoped`

## Make a procedure a skill, not a rule

Move a multi-step procedure and its reference material into a skill, where only the description costs context every session.
A skill's description, even truncated by the harness, costs less each load than an instruction file's whole body.
The harness points a growing instruction file to a skill or a path-scoped rule and stops there; what it never says is what a skill then owes you.
Give its description one sentence naming its exact inputs and the filter it applies, then disclose the rest on demand: references read when needed, scripts whose output alone enters context.
Give the skill a hazards section naming what has gone wrong, and say when an edit to it takes effect.
Put a hazard that guards an action (a write, a live edit, a send) where the action is taken too, a hook if it must hold, otherwise the path-scoped rule for the files involved, and cite it from the skill, since a skill body loads only when invoked and the action is often taken without it.
Keep personal rules in a separate instruction file so the mechanics stay portable, and write a few evaluations before the prose, with the native plugin eval runner or skill-creator's evals, to fix real gaps, not imagined ones.
Anchor: `node .house/check.mjs --only=lengths` caps a rule file far below what a procedure needs, so a procedure that grows has nowhere to hide.
Receipts: `docs/handbook/claude-code.md#make-a-procedure-a-skill-not-a-rule`

## Keep a skill body short, its references one level deep, and its name equal to its directory

Hold the body under 500 lines, the length Claude Code's docs recommend, or a lower cap you configure, and move detail into references rather than appending, and keep references exactly one level deep; a nested file gets partially read.
The harness also truncates a skill's description plus `when_to_use` at 1,536 characters in its listing, and a compaction pass keeps each skill's opening slice and drops the least recent, so a long body is what stops surviving.
Open any reference past the length threshold with a table of contents, so a partial read shows scope.
Write the description in third person, saying what the skill does and when to use it, and offer a default with an escape hatch rather than a menu.
Keep time-sensitive facts out of the method; the full rule on that lives in docs.md.
In a personal or project skill the harness takes the command from `name` and lets the directory name invoke it too, while a plugin skill's name replaces the last segment of its namespaced command; a legal mismatch is an error in both here.
Anchor: check.mjs `lengths` warns on a skill body over 500 lines and on a description plus `when_to_use` over 1,536 characters, and `shape` fails any skill whose name differs from its directory, including a plugin skill.
Receipts: `docs/handbook/claude-code.md#keep-a-skill-body-short-its-references-one-level-deep-and-its-name-equal-to-its-directory`

## Disable model invocation on a skill with side effects

Set `disable-model-invocation: true` on any skill that writes, deploys, or spends, or `user-invocable-only` in `skillOverrides` for one whose file you do not edit (a plugin skill ignores that setting); the harness then blocks a model-initiated call but cannot decide which effects count, and a print-mode run still expands a named skill, so the caller who wrote the string is the gate. Either one also drops a skill named verify or simplify from the run before each commit.
Make the later phases of a procedure explicit opt-in gates rather than an automatic continuation, and set `background: false` on a skill that waits for the person at such a gate: from Claude Code 2.1.337 Desktop, cloud and Remote Control sessions offer "Run in background" for a running skill, and that flag keeps it in the conversation.
Anchor: none (because frontmatter cannot tell which effects are side effects; skill review is the check).
Receipts: `docs/handbook/claude-code.md#disable-model-invocation-on-a-skill-with-side-effects`

## Set the model explicitly on every subagent and workflow agent

Name the model on every agent call, because the harness resolves an omitted one through the subagent model variable and then to the session's model, so a wide fan-out otherwise runs at whatever tier you happened to be in.
Match the tier to the task: mechanical joins and receipt checks on Haiku, code and prose on Sonnet, judgment and adjudication on Opus, even when the session itself is on Opus, because the verdict is the product and Opus is moderately priced.
Keep a subagent, a teammate, or a workflow agent below the session by default, so set the subagent model variable in user settings to the tier below the session's as the floor, knowing it leaves the built-in Explore and Plan agents on their own models; an explicit call-level model still wins, except that the subagent force variable, once set, discards every call-level and definition model, and the workflow model variable replaces every workflow agent's model, the `/deep-research` fork's per-stage models included, so leave both unset where a tiered run matters, and Fable never runs on a subagent unless the user asks for it.
Reach for the plugin's pinned roster before a bare agent call (scout on Haiku, researcher and builder on Sonnet, refuter and debugger on Opus), since each pins its model, effort, and tools in a file the harness enforces.
Name the effort on an off-roster call too, through the Agent tool's `effort` parameter, which a fork ignores: a subagent with no call, pinned, or turn effort, such as a skill's, runs at the subagent effort variable's level when it names one, else at the session's effort when it shares the main conversation's model, and otherwise at its own model's saved level or, with none saved, that model's default, so also set one per model in user settings as the floor, never the effort environment variable, which beats every pinned and per-call effort.
Expect a managed model list to apply as given, not merged with yours, so a named tier can be unavailable.
Expect the harness to substitute rather than fail: a blocked family alias steps down to the newest allowed model in that family, any other blocked name falls back to the inherited model, and the warning shows only in an interactive session, so the checker and the fork's model map are what make the substitution visible.
State the tier a procedure requires and stop when the session is below it, and give a scripted run its budget ceiling, the print-mode flag, or the SDK budget option, which counts subagent spend and refuses further spawns at the cap, so a cost constraint is enforced, not just stated; that figure is a spend estimate, not the bill, and spend can pass it, so leave headroom.
When a bundled workflow exposes no model input, as `/deep-research` does, run a fork of its script by path with a model and an effort on every call (`args.efforts` overrides the stage defaults) and a no-tool line in the scope and synthesize prompts, and run `scripts/house/check-deep-research-upstream.mjs` after each upgrade: read its verdict by name, since each outcome is its own exit code, unchanged needs nothing, drifted means rebuild (run it with `--install`, which rebuilds the fork to the stable path `~/.claude/workflows/deep-research-tiered.js`; a session copies that file into its scratchpad and runs the copy by `scriptPath`, since the Workflow tool starts only a script the session can already read), a missing binary shares drift's exit code but means locate the binary with `--binary=<path>` before anything can be rebuilt, a bundled script missing from a binary it found (as in Claude Code 2.1.340) shares it too but means neither the check nor `--install` can read that version, so keep the installed fork and build a new one with `--binary=<path>` pointed at an older binary, such as 2.1.337, a bad argument means fix the call, and SUNSET means delete the fork.
Give that fork a depth that fits the question: the bundled workflow runs a fixed, large fan-out regardless of what is asked, while the fork scales it, light for a lookup or a single procedure, standard by default, deep for a contested or multi-domain question a decision rides on, with `args.budget` for a field the presets get wrong.
Before launching a fork run, ask the user the verify setting with the depth, each option with its agent count: all claims (`budget.maxVerifyClaims: 500`, which lifts the ceiling) or a stated cap, and launch only on the answer; afterwards `unverified` must be empty and `stats.claimsExtracted` equal `stats.claimsVerified` (on an early return with `stats.claims` above 0, `stats.claims` equal `stats.verified`; zero claims has nothing to verify). A cap fills with central claims first; a run that still drops claims returns a `verifyNote`; extending it (`resumeFromRunId`, the original args unchanged plus the note's `budget.maxVerifyClaims`) replays finished agents only in the same session or one resumed with `claude --resume`, and an older CLI than 2.1.305 re-runs finished `pipeline()` and `parallel()` items, and one older than 2.1.318 re-runs finished agents in a run resumed after a usage limit, each spending nearly the whole run again, so extend only with the user's approval.
Anchor: the eval pair at `plugins/house/evals/explicit-model-tier/`, whose arms differ only in whether each call sets a model.
Receipts: `docs/handbook/claude-code.md#set-the-model-explicitly-on-every-subagent-and-workflow-agent`

## Make a must-hold rule a hook, fail it closed, and test it with real payloads

Turn a rule that must hold every time into a hook; a rule file is advisory context, and only a pre-tool hook stops the action.
Know the floor under the hook: a deny rule is evaluated whatever the hook returns, a bare, safe-mode, or restricted session, a run started with all hooks disabled, or an SDK run whose setting sources leave out the project never loads project hooks, and a cloud session installs no plugin that a repo's or your local settings declare, only the hooks committed in the project's own settings, those of a plugin saved in the repo's .claude/skills folder from Claude Code 2.1.335, and those of a plugin added to the claude.ai account, which reaches only that account and is updated by hand there, so anything that must survive needs a deny rule in managed settings too. A mod that handles `tool.check`, whether the user installed it or a cloud session loads it from the repo's .claude/skills folder from 2.1.335, answers after the pre-tool hooks, and with neither managed settings nor a Team or Enterprise login as the session's credential it can approve a call a deny rule refused or a hook blocked, so read what a mod approves before enabling or committing it.
Fail it closed: a crash, a missing helper, or an unreadable payload denies rather than passing quietly, since by default the harness reads any exit but the blocking one as no objection and lets a stalled pre-tool hook through on timeout; set the hook's `onFailure` to `block` as the floor, so a hook that cannot start, times out, or exits with an unexpected code blocks the call, and keep the script's own denial, which names its reason and still holds on a CLI that ignores the key. Keep every path a plugin hook reads inside its plugin folder, since a marketplace install usually copies only that folder, and from 2.1.335 a cloud session fails a hook that reaches above it with `../`, which can block shell commands.
Know where that exit stops binding: of the events around a tool call, only the pre-tool event blocks the call on a failing exit, while the permission-request event ignores it and runs on, so a guard there has to deny through its decision object instead.
Fail its text handling closed too: where a guard rewrites the command before matching, err toward rewriting less than intended, since text left in only adds denials while text wrongly removed hides the verb and bypasses. Pin both directions in the tests.
Keep the decision in the script rather than a hook's fine-grained filter, which the harness itself documents as best-effort, unfit for a hard allow or deny.
Name Monitor beside Bash in a command guard's matcher: Monitor runs a shell command under Bash's permission rules, and a CLI before 2.1.314 runs no Bash-matched hook for it.
Escalate as autonomy rises, from a prompt, to a check the agent runs before you walk away, to a hook, to a verification subagent.
Read a permission block as evidence of a wrong step earlier, not as an obstacle to route around.
Anchor: `bash tests/hooks/run.sh` pipes real payloads straight into this package's own hook script, with a denied case, an allowed case, and a planted internal failure.
Receipts: `docs/handbook/claude-code.md#make-a-must-hold-rule-a-hook-fail-it-closed-and-test-it-with-real-payloads`

## Run adversarial review in a fresh subagent with a named lens

The harness ships a review that already runs in its own subagent over the branch diff and, on most models, reports only bugs and CLAUDE.md violations; start there and add what it lacks: a per-task named lens, and, on every model, a reviewer told to flag only correctness and requirement gaps. Send any other reviewer as an ordinary subagent, never a fork, since a fork inherits the whole conversation the reviewer is meant not to see.
Give the native review a lens the repo always wants in a root `REVIEW.md` on the default branch, and a lens one folder always wants in a `REVIEW.md` in that folder (not a test, example, generated, or vendored one, which the hosted review skips): the hosted review reads both (a folder's file only from a protected branch), and the local `/code-review` follows the root file from Claude Code 2.1.333 and a folder's file above a committed change from 2.1.334, and in a cloud session follows a repository's `REVIEW.md` only from 2.1.341.
Send a refuter when a wrong change would cost something the gates cannot catch: logic, a guard or hook, facts or numbers someone will act on, or text many repos follow; a prompted reviewer usually reports something even when the work is sound, so match the review to the risk rather than to a category.
For a small text or mechanical change a gate covers, reading the diff and rerunning the tests yourself is usually enough.
Call a finding a must-fix only when it names a concrete failure: something unsafe, irreversible, or that makes the work wrong or impossible to follow. Added machinery is a cost its fix must justify, so have the refuter name the simplest fix that closes the failure.
Keep reviewing while a round returns a must-fix and stop at the first round that returns none, scoping each later round to the last round's fixes and what they touched; a verdict, not a count, says whether another round is worth it.
Before a third round, tell the user what each round found, what the next will check, and why the rounds are converging. When must-fixes sit inside the last round's fixes or one defect class keeps returning, the design is the problem: hand it to the user, offering a simplification pass that keeps the safety core and a check scoped to it as one way on. The user can stop or extend review at any point.
Delegate file-heavy investigation the same way, so only the summary reaches the main context; the full rule on a verify phase's UNVERIFIED lives in evals.md.
Let the reviewer apply mechanical fixes in its own commit, and land judgment-level changes as proposals.
Remember that a background review applies its fixes outside the session's checkpoints, so `/rewind` restores only the files the session had already edited and git is the only way back for the rest.
After an interrupt, work inline; a killed workflow relaunched with the same script in the same or a resumed session may return its finished agents' saved results. A script whose agents start in a fixed order reruns its unfinished agents plus every agent started after a failed one (stopping one agent alone counts as failing): price those. For a script whose start order depends on completion, such as a `pipeline()` with no barrier, or when unsure, give the user the cost of a full rerun before resuming (one such resume served 22 of 348). Recover a killed fan-out of plain agent calls from its transcripts rather than re-running it.
Anchor: none (because a lens is prose, not a flag; the review report is the only artifact).
Receipts: `docs/handbook/claude-code.md#run-adversarial-review-in-a-fresh-subagent-with-a-named-lens`

## Plan when the approach is uncertain, and clear the context after two failed corrections

Plan first when the approach is uncertain or the change spans files, and skip it when you could describe the diff in one sentence, since planning has real overhead.
After a failed attempt, `/rewind` to just after the reads that were useful and re-prompt with what was learned, rather than correcting on top of it, since a reset that drops tool results loses those reads.
Choose Restore code and conversation, stop or wait for any background review the failed attempt launched, then check `git status` and `git log` for what the failed attempt itself made after the rewind point and the checkpoints did not track (Bash changes to files Claude never edited with its file tools, its own commits, its own background review's fixes), and undo only those with git, reverting by hunk, not by file, where the user also edited that file, so the re-prompted conversation does not build on changes it no longer knows about; leave the user's edits and other sessions' commits alone, and ask the user when you cannot tell who made a change.
Clear the context after two failed corrections on the same issue, counting a rewound re-prompt that fails as one; a context full of failed approaches loses to a clean session with a better prompt.
Re-read the source of a ruling immediately before you act on it, not once at session start, since a ruling can land mid-session.
Anchor: none (because the harness cannot see that a correction failed; the second failed correction is the signal).
Receipts: `docs/handbook/claude-code.md#plan-when-the-approach-is-uncertain-and-clear-the-context-after-two-failed-corrections`

## Keep a session to one task, and start fresh rather than resume a large idle one

Claude Code resends the whole conversation on every request, so a long session pays for its history on each turn, and the first message after an idle gap longer than the cache lifetime rewrites the whole context into the cache at the write price.
Keep a session to one task and `/clear` between unrelated tasks, which costs nothing.
When stepping away from a session whose context has grown large, leave a handoff in the repo and start fresh rather than resume; resume only when the history itself is the work.
Compact at a natural break while the cache is warm, never right after an idle gap, since `/compact` is itself a request that reads everything it summarizes.
Watch `/context` or the status line for size, and the prompt-cache line in `/usage` for misses.
Keep auto-compact on, compacting below the full model window, as the backstop for a session nobody wrapped up: as Claude Code 2.1.334 rolls out, the default `auto` window does that near 400K on most current 1M models, so where `/autocompact` shows the full window, run `/autocompact <size>` for that model, which saves per model, since a top-level `autoCompactWindow` loses to a per-model entry in the same file and replaces `auto` on every model without one.
Correcting a failed approach is the section above's; the handoff's shape is the section below's.
Anchor: `house doctor` prints an `auto-compact:` line saying whether it is on and where its window comes from, information only, and never a failure; Claude Code's native resume dialog is the floor, but it appears only on Pro, Max and Ultra plans; the `plugins/house/hooks/resume-cost.mjs` SessionStart hook states the rewrite cost in dollars on resume and also covers API-key and cloud-provider billing, where the dialog does not appear, the `plugins/house/hooks/idle-cache-hold.mjs` UserPromptSubmit hook holds the first prompt after an idle gap once, and the `plugins/house/hooks/pre-compact.mjs` PreCompact hook asks the compaction summary to keep a handoff's exact values and say a compaction happened.
Receipts: `docs/handbook/claude-code.md#keep-a-session-to-one-task-and-start-fresh-rather-than-resume-a-large-idle-one`

## Treat git state as shared across sessions

Assume another checkout, or a cloud session such as auto-fix on the pull request, can move your branch mid-run and strand uncommitted work; ask before switching and commit early.
Enter a worktree before the first edit or branch as the first step of every plan, preferring the harness's worktree tool, which applies its base-branch, include, and isolation defaults, over a manual `git worktree add -b <branch> <path> origin/<default>`, which skips them and fails read-only inside the Bash sandbox on macOS and Linux; the main checkout is what every peer and the user hold.
After a branch is pushed and the tree is clean, run `git fetch`, then start the session's next branch inside the same worktree (`git switch -c <branch> origin/<default>`) instead of opening another, since a new worktree starts with a cold prompt cache and can reload the path-scoped rules the session already holds; open a second worktree only for a parallel writer. Where the permission layer refuses the switch, or a sandboxed switch fails to update protected files such as those under `.claude`, open the next worktree through the harness tool instead, and do not retry the switch another way.
Never create a branch in the main checkout, not even for a one-commit change: the rubric that would license an exception is one every session answers in its own favor, and a worktree costs one command.
Leave the main checkout on the default branch for reading, merging, and cleanup.
Read the current branch immediately before every commit and push, not what it was at session start.
Squash-merge another session's branch, not rebase it, and never force-clean a checkout you do not own.
Anchor: the pre-tool branch guard at `plugins/house/hooks/no-direct-master.sh`, which re-reads the branch on every git command it sees and refuses a `checkout -b` or `switch -c` in a main checkout. If the worktree feels costly, the levers are a `.worktreeinclude` file, `worktree.baseRef`, and a `WorktreeCreate` hook recipe, in the receipt. A cloud session installs no plugin that repo or local settings declare, so the guard runs there only for an account that added the plugin on claude.ai (updated by hand, so it can lag); the github module's committed `SessionStart` entry arms the git-hook floor in a single-repo session without it, with branch protection or rulesets on the host above it.
Receipts: `docs/handbook/claude-code.md#treat-git-state-as-shared-across-sessions`

## Keep the committed settings narrow and the local settings local

Commit an allowlist covering the repo's own script surface and read-side platform commands, nothing broader, and authorize deploy and egress verbs through a skill instead.
Allow-list network fetches per domain rather than blanket, and pin the servers and services the project enables by name rather than inheriting whatever is installed, since a print-mode run loads them with no approval prompt, while the same run in a checkout nobody trusted ignores the committed allow list.
Pin them from the deny side too, since the disable list binds in every session type including an untrusted checkout, and give a scripted run the strict server-config flag so it connects only what it was handed.
Reach for a deny rule when you want the blanket, since a deny can wildcard every tool of every server while an allow must name its server; keep a parameter-scoped rule on a server tool out of settings, since the loader drops it, noting that only in the interactive start dialog and a doctor line; pass a parameter-scoped deny as the one-session disallowed-tools flag when a scripted run needs it.
Keep the wide accreted list in `settings.local.json`, gitignored and free of machine paths, since the harness saves no "don't ask again" approval to a copy git tracks, and forward-declare a script you are about to add so its first run prompts nothing.
Prune it on a cadence, since permission lists merge across scope rather than override, so one broad grant supersedes every narrow one and a stale entry outlives the rename that orphaned it.
Shape the list rather than only pruning it: allow a tool broadly and deny its escape hatches, since hazards are finite and stable per tool while safe invocations are unbounded, growing with every approval.
Write each deny in both the leading and the interior form, and run it against the invocation it must block and the innocent one it might catch; a pattern's reach is not what reading it suggests.
Say in the file that this is not a boundary, since a heredoc and a pipe still run under a broad allow and are deliberately left open, auto mode suspends a broad allow in favor of its classifier, and only a hook, or the sandbox where it is on and set to fail rather than run unsandboxed, enforces independent of command text; never grow the deny list chasing completeness.
Leave the allow half to the operator; an agent can tighten a settings file but cannot grant itself a permission in one.
Expect a path deny to miss a search that names no path, and a search tool the client treats as read-only to run with no allow naming it; keep a path out of a built-in search with a hook and out of a shell search with a sandbox read deny, and read tool results for it as the fallback.
A tested reference allowlist with a deny list of each tool's escape flags lives at `plugins/house/templates/settings.json`; render never writes it, so copy it by hand rather than writing the deny list from scratch.
Anchor: `node .house/check.mjs --only=agent-config` fails on a committed API base URL override, approval of every project server, a bypass permission mode, or `sandbox.autoAllowBashIfSandboxed: true`.
Receipts: `docs/handbook/claude-code.md#keep-the-committed-settings-narrow-and-the-local-settings-local`

## Read a resume file as a harness artifact, not a handoff

Treat a checkpoint file the harness writes as a record of where a session stopped, not a protocol the next session follows.
It carries a session id, a snapshot ref, and a resume command, not state anyone can diff, and it is stale the moment the tree moves.
Anchor: the `/house-rules:wrap-up` skill, which produces the handoff artifact so a checkpoint file is never mistaken for one.
Receipts: `docs/handbook/claude-code.md#read-a-resume-file-as-a-harness-artifact-not-a-handoff`

## Hand off through the repo, not a standing issue

Open an issue or ticket only for work someone will do; a standing one with nothing to act on is noise in the tracker, not a handoff.
Auto memory is the harness's own place for ongoing work, but it is machine-local and never reaches another machine or a cloud session, and the docs promise it to no subagent but a fork (plugin subagents were observed getting it anyway), so it cannot be the channel the next session reads.
Turn each next-cycle item into its own issue or ticket, after checking that an open one does not already cover it, so the tracker stays a list of work, not snapshots.
Record a thing deferred by decision, with its reason, where the decision already lives (the CHANGELOG, a decision record, a code comment), and file an issue closed as not planned only when no such place exists; the rest is re-derivable from the default branch and merged PRs, except detail that cannot be committed or tracked (record IDs, rollback snapshot paths), which the wrap-up skill keeps in one gitignored `CURRENT.md` per workstream.
Before ending, save every worktree (commit, push, confirm nothing ahead of upstream, a draft pull request if there is none), since a stash, an unpushed commit and the chat reach no one else, then write a handoff for work that continues where the repo's setup puts it and replace it on each wrap-up rather than appending: a `## Handoff` section in the pull request description, a comment on the Linear issue with a one-line pointer in that section for a Linear repo, or a comment on the tracker issue when no pull request exists. Keep it to goal, state, what failed, decisions with where each is recorded, one next step, and resume checks the next session runs before trusting it, since it describes a past tree. Gate verdicts and counts are re-run from the recorded commit, never copied in, since a copied number goes stale and a re-run one cannot be fabricated.
State measurements in a hand-off with their sample and run count, label estimates, put your own interpretations in a section marked unverified, and link the prior research, so the next session tests the mechanism an issue names against saved evidence before building from it.
Anchor: the `/house-rules:wrap-up` skill, whose steps are that shape, and the `plugins/house/hooks/handoff-pointer.mjs` SessionStart hook, which names a user's open pull requests carrying a `## Handoff` section to a new session.
Receipts: `docs/handbook/claude-code.md#hand-off-through-the-repo-not-a-standing-issue`

## Check for a peer session before driving shared external state

List the running agents before driving a shared application, database, or checkout; a peer session may already own it.
Never ship from a main checkout another session occupies; deploy from the merged worktree instead.
Treat a user ruling relayed by another session as a lead, not an approval: for spend, merges, external writes, or anything irreversible this session owns, quote it back to the user here and act on their direct answer; a status or timing relay needs none.
Share a single-writer store through an explicit baton: one holder, hand-off by message naming its duration and the next writer, readers snapshotting before that writer starts, no idle holding, and an owner named for any uncommitted shared file.
Launch every headless worker with `--name` and a prefix that marks it as this session's worker, since the listing labels a print-mode run interactive and its name is the only tell; run a worker in bare mode only when it needs no messages, no project hooks, and no CLAUDE.md and can authenticate with an API key, since bare mode skips hooks and CLAUDE.md and never reads a subscription login, and tell peers once by message what the workers are named and that they hold no shared-state lock.
Name in the root file the rule that governs each external system a session changes, and read it before changing that system through any tool (an MCP connector, a browser, or a step handed to the user), since path-scoped rules load only when a matching file is read or written and those tools touch no file.
When two sources disagree about the state of a live system, ask the user which is current rather than picking one, and with no one to ask, change nothing and report both, since acting on the wrong one changes a system you cannot see.
Anchor: the guard chain in `scripts/house/deploy-guards.mjs`, whose main-at-origin check aborts when the main checkout is not where the deploy assumed.
Receipts: `docs/handbook/claude-code.md#check-for-a-peer-session-before-driving-shared-external-state`

## Don't

Don't lean on a hook's fine-grained filter for a hard allow or deny; match broadly and keep the decision in the script.
Don't enumerate safe invocations where a deny on the escape hatch would do, and don't ship a deny pattern you have not run.
Anchor: each prohibition above is the negative of a rule in this file; that rule names the enforcement.
