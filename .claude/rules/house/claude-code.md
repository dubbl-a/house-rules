---
paths:
  - ".claude/**"
  - "CLAUDE.md"
---
<!-- house-managed v0.27.0 module=claude-code source=modules/claude-code/rules/claude-code.md body-sha256=ae3c7555be9591fc85838e8278307b7dff8499eda7d9168bbf2dc5f42ce8e8a5 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
# Claude Code: authoring

What belongs in the root file, what belongs in a scoped rule, and what belongs in a skill. What has to be a hook is in claude-code-hooks.md, and how a session is run is in claude-code-sessions.md.

## Put only what Claude would get wrong without it in the root file

Ask of every line whether removing it would cause a mistake, and cut the line when the answer is no.
A file layout, a dependency list, or generic craft advice is derivable from the code; a non-guessable command, a differing convention, and an environment quirk are not.
Open the file by naming what to read first and which file wins a conflict, and send personal working preferences and collaboration feedback that is not a strict rule to auto memory, but an operational fact (credential and scope, schedule, ID, decision, process, system behaviour) to its repo home by PR unless it cannot be committed (see the handoff section in claude-code-sessions.md), so the file holds rules only.
The harness advises this already but stops at advice and warnings: its checkup proposes cutting derivable content, and its length warning at startup and in status never blocks a long file.
Anchor: `node .house/check.mjs --only=lengths` warns, without failing, when the root file passes the line count in its own `CLAUDE.md` entry in `lengthLimits` or has no such entry.
Receipts: `docs/handbook/claude-code.md#put-only-what-claude-would-get-wrong-without-it-in-the-root-file`

## Keep the auto-memory index to hooks, and hold it under its cap

Write one line per memory as the cue to open the file, not the fact itself, since the index loads every session while the topic file loads only on demand. Put an instruction Claude must follow in a `CLAUDE.md` or a rule file, not the index: from Claude Code 2.1.348 the index no longer reaches Claude as instructions to follow exactly.
Move any fact the index is the only copy of into its topic file before shortening the line; a trim that loses the fact is worse than the long line it replaced.
The harness reminds Claude to shorten the index after a write that nears its load ceiling and returns an error on one that passes it; treat that as the floor and add what it cannot see.
Keep the newer cue when a later memory supersedes an earlier one, and let the older topic file record the hand-off so the index never carries two answers.
Run `house-rules:trim-memory` when the harness's shorten reminder or the checker warning appears.
Treat the documented load ceiling as a cliff rather than a budget, because everything past it is dropped on the next load and no session says so.
Anchor: `node .house/check.mjs --only=lengths` warns, and never fails, when the index nears either load ceiling or carries a line too long to be a cue, and stays silent where no memory index exists.
Receipts: `docs/handbook/claude-code.md#keep-the-auto-memory-index-to-hooks-and-hold-it-under-its-cap`

## Give a domain rule a paths list, and never leave a rule file unscoped

Scope every domain rule with `paths:` so a session that never touches the domain never pays for it.
A rule file with no `paths:` is not unscoped, it is always-on at root-file priority, so if it belongs in every session move it into the root file instead; the one exception is the list of rule headings render writes beside the vendored rules, left without `paths:` so every session knows which rules exist.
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

## Don't

Don't leave a rule file without a `paths:` list, other than the list of rule headings render writes beside the vendored rules, or put a multi-step procedure in a rule where a skill would hold it.
Don't let a skill with side effects stay open to model invocation.
Anchor: each prohibition above is the negative of a rule in this file; that rule names the enforcement.
