---
paths:
  - ".claude/**"
  - "CLAUDE.md"
---
<!-- house-managed v0.27.0 module=claude-code source=modules/claude-code/rules/claude-code.md body-sha256=33b2ae8f90986475c76fad2fc630972919d32529515a965b0421ed26a3932ad7 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
# Claude Code: authoring

What belongs in the root file, what belongs in a scoped rule, and what belongs in a skill. What has to be a hook is in claude-code-hooks.md, and how a session is run is in claude-code-sessions.md.
Each rule's background and evidence is under the same heading in the house-rules package's `docs/handbook/claude-code.md`.

## Put only what Claude would get wrong without it in the root file

Ask of every line whether removing it would cause a mistake, and cut the line when the answer is no.
A file layout, a dependency list, or generic craft advice is derivable from the code; a non-guessable command, a differing convention, and an environment quirk are not.
Open the file by naming what to read first and which file wins a conflict, so the file holds rules only. Send personal working preferences and collaboration feedback that is not a strict rule to auto memory, and an operational fact (credential and scope, schedule, ID, decision, process, system behaviour) to its repo home by PR, unless it cannot be committed (see the handoff section in claude-code-sessions.md).
Anchor: `node .house/check.mjs --only=lengths` warns, without failing, when the root file passes the line count in its own `CLAUDE.md` entry in `lengthLimits` or has no such entry.

## Keep the auto-memory index to hooks, and hold it under its cap

Write one line per memory as the cue to open the file, not the fact itself, since the index loads every session while the topic file loads only on demand. Put an instruction Claude must follow in a `CLAUDE.md` or a rule file, not the index, which Claude does not treat as instructions to follow exactly.
Move any fact the index is the only copy of into its topic file before shortening the line; a trim that loses the fact is worse than the long line it replaced.
Keep the newer cue when a later memory supersedes an earlier one, and let the older topic file record the hand-off so the index never carries two answers.
Run `house-rules:trim-memory` when the harness's shorten reminder or the checker warning appears, since everything past the load ceiling is dropped and no session says so.
Anchor: `node .house/check.mjs --only=lengths` warns, and never fails, when the index nears either load ceiling or carries a line too long to be a cue, and stays silent where no memory index exists.

## Give a domain rule a paths list that resolves, and never leave a rule file unscoped

Scope every domain rule with `paths:` so a session that never touches the domain never pays for it, and make each glob's first segment resolve on disk: a rule whose glob matches nothing never loads, and the harness gives no warning.
A rule file with no `paths:` is not unscoped, it is always-on at root-file priority, so if it belongs in every session move it into the root file instead; the one exception is the list of rule headings render writes beside the vendored rules, left without `paths:` so every session knows which rules exist.
Confirm the scoping works before you count on it, by reading `/context all` yourself and checking that the rule is not listed at launch, since frontmatter that does not parse loads the rule in every session. Grep the rules directory when no matching file is open.
Put a rule that must survive compaction in the root file, since a scoped rule is summarized away and returns only when a matching file is touched again.
Anchor: check.mjs `drift` fails a rule file with no `paths:` list or a glob whose first segment is not in the tree, and `coload` caps the summed budget of the rules that match any one path.

## Make a procedure a skill, not a rule

Move a multi-step procedure and its reference material into a skill, where only the description costs context every session, and disclose the rest on demand: references read when needed, scripts whose output alone enters context.
Give the skill a hazards section naming what has gone wrong.
Put a hazard that guards an action (a write, a live edit, a send) where the action is taken too, a hook if it must hold, otherwise the path-scoped rule for the files involved, since a skill body loads only when invoked and the action is often taken without it.
Write a few evaluations before the prose, so the skill fixes real gaps and not imagined ones, and keep personal rules out of it.
Anchor: `node .house/check.mjs --only=lengths` caps a rule file far below what a procedure needs, so a procedure that grows has nowhere to hide.

## Keep a skill body short, its references one level deep, and its name equal to its directory

Hold the body under 500 lines, or a lower cap you configure, by moving detail into references one level deep; a nested file gets partially read. Open a long reference with a table of contents.
Write the description in third person, saying what the skill does, its exact inputs, and when to use it, and offer a default with an escape hatch rather than a menu.
Keep time-sensitive facts out of the method.
Anchor: check.mjs `lengths` warns on a skill body over 500 lines and on a description plus `when_to_use` over 1,536 characters, where the harness cuts it, and `shape` fails any skill whose name differs from its directory, including a plugin skill.

## Disable model invocation on a skill with side effects

Set `disable-model-invocation: true` on any skill that writes, deploys, or spends; the harness then blocks a model-initiated call but cannot decide which effects count. For a skill whose file you do not edit, or one named `verify` or `simplify`, load the `house-rules:configure-claude-code` skill first (at `plugins/house/skills/configure-claude-code/SKILL.md` in the public `dubbl-a/house-rules` repo where the plugin is not installed).
Make the later phases of a procedure explicit opt-in gates rather than an automatic continuation, and set `background: false` on a skill that waits for the person at such a gate.
Anchor: none (because frontmatter cannot tell which effects are side effects; skill review is the check).

## Don't

Don't leave a rule file without a `paths:` list, other than the list of rule headings render writes beside the vendored rules, or put a multi-step procedure in a rule where a skill would hold it.
Don't let a skill with side effects stay open to model invocation.
Anchor: each prohibition above is the negative of a rule in this file; that rule names the enforcement.
