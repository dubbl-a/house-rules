# Claude Code: authoring

What belongs in the root file, what belongs in a scoped rule, and what belongs in a skill.

## Put only what Claude would get wrong without it in the root file

Cut any root-file line whose removal would cause no mistake: keep non-guessable commands, differing conventions and environment quirks, not file layouts, dependency lists or generic advice. Open the file by naming what to read first and which file wins a conflict. Send personal preferences to auto memory and operational facts (IDs, schedules, decisions, processes) to their home in the repo by PR, unless they cannot be committed.

## Keep the auto-memory index to hooks, and hold it under its cap

Write each memory index line as a cue to open its topic file, not the fact itself, and move any fact only the index holds into its topic file before shortening the line. When a later memory supersedes an earlier one, keep only the newer cue. Run `house-rules:trim-memory` when the harness says the index is near its cap, since everything past the cap is dropped silently.

## Give a domain rule a paths list that resolves, and never leave a rule file unscoped

Give every domain rule file a `paths:` list; a rule that belongs in every session goes in the root file instead. Check that `/context all` does not list the rule at launch, since frontmatter that fails to parse loads it every session. A rule that must survive compaction belongs in the root file.
Give every rule file a `paths:` list whose globs each start with a segment that exists on disk, since a glob matching nothing means the rule silently never loads. A rule that must hold in every session or survive compaction belongs in the root file.

## Make a procedure a skill, not a rule

Put a multi-step procedure and its reference material in a skill, not a rule, with a one-sentence description naming its inputs and filter, references read on demand, and a hazards section. Put a hazard that guards a write, live edit or send where the action is taken as well (a hook if it must hold, else the path-scoped rule), since a skill body loads only when invoked. Write a few evaluations before the prose.

## Keep a skill body short, its references one level deep, and its name equal to its directory

Keep a skill body under 500 lines, moving detail into references exactly one level deep, and open a long reference with a table of contents. Write the description in third person, saying what the skill does and when to use it, within 1,536 characters together with `when_to_use`. Make the skill's `name` equal its directory name.

## Disable model invocation on a skill with side effects

Set `disable-model-invocation: true` on any skill that writes, deploys or spends, or `user-invocable-only` in `skillOverrides` for one whose file you cannot edit, except a plugin skill, which ignores that setting. Make the later phases of a procedure explicit opt-in gates, and set `background: false` on a skill that waits for the person at one.
