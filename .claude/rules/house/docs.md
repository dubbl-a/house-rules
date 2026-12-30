---
paths:
  - "CLAUDE.md"
  - "AGENTS.md"
  - "README.md"
  - "CHANGELOG.md"
  - ".claude/rules/**"
  - ".claude/skills/**"
  - "docs/**"
---
<!-- house-managed v0.34.4 module=docs source=modules/docs/rules/docs.md body-sha256=ec4d8f6db7e65fdd6b4142b6d7eaf6abb0c9b3abccc8d90301001f45eddaf8ad DO NOT EDIT: propose upstream (dubbl-a/house-rules), or copy your edit out and house render --apply --force-managed <path> -->
<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/docs.md`. -->
# Maintaining the docs

## Anchor every claim to a grep-able token, name only commands that exist, and run the docs gate before pushing and in the build

In every claim about the code, the interface, or a command, name a token a reader can grep: a file path, a script, a component, a section id, a class prefix, or an env variable. Check the claim against the code first. When no real token exists, do not invent one: generalize the claim so it stays true after the next refactor.
Never write a command, script, path, or environment variable into a document before it exists. Mark a deliberately archival command inline with its reason.
Before opening a docs pull request, walk each documented command against the repo's script list and hooks, and fix any contradiction in that pull request instead of filing it.
Run the docs gate, `node .house/check.mjs --only=drift,todo`, before pushing a branch that touches documents, and wire it into the pre-build step and the pull-request check. The gate checks only some kinds of name, so grep for a function, a table, a flag, or a bare file name yourself.
<!-- Anchor: `npm run check:docs` checks only some kinds of backticked token in a scanned doc: each `npm run <name>` and bare script token against the repo's script list, a script behind a runner command, paths and globs under a known top-level folder, heading links, #section ids, names in capitals with an underscore, and component names and class prefixes only where `componentSuffixes` or `classPrefixes` is set. It passes any other token without a word. A section id, env variable, constant, or class prefix resolves only against the code under `modules.docs.config.haystackDirs`, so an empty list fails them. Nothing checks that the build or the pull-request check still runs the gate. -->

## Put a fact where its litmus test says it belongs

Give working rules, a runbook, strategy, the changelog, reference, and orientation each their own document (the README for a landing human, the archive for a dated observation), restating neither the code nor the manifest.
Say outright when a method doc is meant to be copied, and keep its worked examples.
Route auto memory by the same test: personal working preferences and collaboration feedback stay there, and a fact that is true and needed for another person or machine belongs in the repo.
Keep the four documentation modes apart (tutorial, how-to, reference, explanation).
Give a work stream's state one home and link to it from the others.
<!-- Anchor: none (because fact placement is a judgment call). -->

## State a rule as imperative, why, anchor, receipts, and keep dates, names, and measured numbers out of it

Make the heading itself the rule, in the imperative. Under it write the instruction, with a one-clause why where the why decides a case the rule does not name. State a prohibition in the rule it belongs to.
End the section with an unindented one-line comment, `<!-- Anchor: ... -->`, holding what enforces the rule, or `none (because ...)`, and the pointer to its receipt. Claude Code drops such a comment when it loads the file, so nothing a session has to do may stand only there.
Cite a receipt by its quoted heading, and title each archive entry as a one-line lesson. Where one archive file holds the evidence for every rule in the file under that rule's own heading, name it once in the introduction instead.
Make each rule specific enough to act on and general enough to leave judgment open.
Keep em dashes out of prose. The scan always covers the README, and by default detects any website or knowledge base people read, public or internal to a team; `modules.docs.config.emDash.paths` adds more, `exclude` removes a file with its reason beside it, and `detect: false` turns detection off. Agent-facing files and verbatim records stay out.
When a rule needs a date, a name, or a measured number to state itself, move that evidence to the archive and leave the rule.
Keep tuned constants in code and reference them by name from the docs. A pinned figure is the one exception: its as-of date travels with the figure, never the rule.
<!-- Anchor: `npm run check:house` (shape) fails a house rule file with a heading that is not imperative, a rule with no anchor comment closed on its own line, or a date-like or percent-like token in its prose, and fails an em dash in any file `modules.docs.config.emDash` puts in scope. It does not check the shape of a rule file the repo wrote itself; review does. -->

## Keep files under budget: cut instead of appending, trim on a fixed cadence, split only to narrow what loads, and raise a ceiling only with a written reason

Hold every document to its own ceiling: root file, rule files, README, skill bodies, handbook chapters. The Claude Code docs say a file over 200 lines "may reduce adherence".
Give a doc that a rule tells sessions to read at start a `lengthLimits` entry of `{lines, bytes}`, and give a paragraph rewritten every session a stated size.
Raise a ceiling with a `ratchetRaises` entry naming the path, the old limit (the file's ratchet entry, or its configured limit when it has none), the new limit, the reason, and the date decided.
When you add to a document, trade something out. Cut any paragraph that records that something happened rather than changing what the next session does.
On each trim, look across the root file and the rule files for a section to delete. A pass that finds no candidate cuts nothing.
Trim the root file with the `house-rules:trim-claude-md` skill.
Treat these as bloat: a script walkthrough, a versioned stack list, a file-conventions list, three-level nesting, and example code that is not a workaround.
Prune on evidence too: shorten the file when one of its rules keeps getting ignored, and reword it when sessions ask a question it already answers.
Split a topic only when a session then loads less: into a path-scoped rule, a nested instruction file, or a skill and its references. An `@` import and a rule with no `paths:` load at launch, so they narrow nothing. Keep a nested `CLAUDE.md` or a path-scoped rule under the harness's per-file limit for files that load on demand (`ON_DEMAND_INSTRUCTION_MAX_CHARS` in `.house/check.mjs`), since past it Claude receives only the start.
Pick the remedy by what is squeezing: split too many rules into a path-scoped directory along a real axis (write-side, measurement, dated evidence), never by size alone; move too much history to the archive with one-hop links; start a new subsystem as its own path-scoped file, not in the root file.
When you split, name the sibling and the structural blind spot it fills, cross-reference it, and say its rules are never restated here.
Take a path off a rule only when its text guides no work on that file. Check each file that loses the rule against the rule's sentences, and send a refuter over any narrowing, since the checker cannot see that loss.
Resolve a co-load collision in this order: narrow the colliding module's path slot in `house.json`, tighten this repo's own `paths:`, trim what loads together, and only then raise `maxCoLoadLines` or the `coload:bytes` record, with the entry the checker's message describes.
<!-- Anchor: `npm run check:house` (lengths and ratchet) tightens on every shrink, and lengths also warns, without failing, on a path-scoped rule or nested `CLAUDE.md` past that limit. Co-load caps the summed lines and bytes of every rule whose `paths:` match one file, comments included, since agents other than Claude Code receive them. -->

## Opt a point-in-time doc out with a file-level reason

Scan the archive tier for drift by default, and opt a point-in-time document out at file level with its reason in the marker: a day-captured survey, a superseded design doc, a spec with deliberate forward references.
Set `scanArchive: false` in `house.json` to keep a repo's prior opt-in posture (an archive tier excluded wholesale, not marked file by file), and say plainly which posture the repo runs.
The em-dash scan ignores the file-level marker, so give a verbatim record a `modules.docs.config.emDash.exclude` entry with its reason.
Open such a file with its contract: read each entry as an observation from its date, and keep the rule it taught in the rule file. Head a superseded doc with a banner naming what happened instead of deleting it, and state the supersession inside the new doc.
Start a new cycle as a sibling directory, never an in-place edit of a closed one, and make resolution fail closed on a missing set.
Say so when a repo has no archive yet, and create the first when a domain earns it.
Put maintainer notes in block-level HTML comments. The harness strips them from a CLAUDE.md or rule file before context, but keeps them inside a code block and in any file opened with the Read tool, so write those for that reader.
<!-- Anchor: `npm run check:docs` honors the `scanArchive` flag and the file-level and per-line ignore markers, and fails on a file-level opt-out with no reason after its colon; a marker that never closes opts nothing out. -->

## Ship the docs and changelog edit in the same PR as the change

Ship the docs edit whenever a change adds or renames a script, an env variable, an endpoint behavior, or a maintenance step. Answer the pull-request template's docs check where there is one, and say in the body that you checked when no edit was needed. Ship every artifact produced, including ones the script's own instructions forget.
A docs-only pull request is fine; skills follow the docs workflow, not a code deploy.
Log in the changelog only what the audience would notice, by hand, under an unreleased heading in reverse-chronological dated sections; leave refactors, infra, and silent fixes to git history.
When two open pull requests would add entries at the same position of an append-style document, add the second one's entries after the first merges, still in that second pull request, and say in its description that they are owed.
Open a change entry by saying plainly whether the substance moved, then what changed and what is open. When a no-op refactor turns up a real bug, split it out as a correction.
<!-- Anchor: the pull-request template's docs-check binary, plus `npm run check:docs` as a step in the pull-request workflow. -->
