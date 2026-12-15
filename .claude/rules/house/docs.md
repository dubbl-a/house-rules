---
paths:
  - "CLAUDE.md"
  - "README.md"
  - "CHANGELOG.md"
  - ".claude/rules/**"
  - ".claude/skills/**"
  - ".claude/commands/**"
  - "docs/**"
---
<!-- house-managed v0.27.0 module=docs source=modules/docs/rules/docs.md body-sha256=347339aea4fd32bcd30245daf5387d9afa92dfec4f046ac17ab015a6fc4ca29c DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
# Maintaining the docs

These rules govern the repo's own documents: the root file, the rule files, the README, the changelog, skills, commands, and the archive. Each rule names what enforces it and links its handbook chapter.

## Anchor every claim to a grep-able token

Write every claim about the code, interface, or a command so it names a token a reader can grep: a file path, a script, a component, a section id, a class prefix, or an env variable. Free-form prose drifts silently when renamed; an anchored claim fails the gate on that commit.
Name the page by the file that renders it and the section by its id, not what a reader would see. When a claim cannot be anchored (editorial intent, future tense, an external resource), generalize it to stay true after the next refactor.
Verify a claimed technology change against the code before writing the rule that describes it; a rule can be wrong on the day it is written.
Anchor: `npm run check:docs`, which resolves every backticked token in a scanned doc; an env variable, constant, or class prefix resolves only against the code under `modules.docs.config.haystackDirs`, so an empty list fails them.
Receipts: `docs/handbook/docs.md#anchor-every-claim-to-a-grep-able-token`

## Run the docs gate before pushing and in the build

Run the docs gate locally before pushing any branch that touches documents, and wire it into the build and the pull-request check: local is the loop, the build and the check are the net.
A gate you only meet through a red badge after review costs a round trip per typo, and that round trip is what makes people stop running it.
Anchor: `npm run check:docs`, which the adopter wires into the build's pre-build step; the github module's pr-checks scaffold runs the full checker, drift included, and `house render --apply` writes it only where it is absent, and either not offered before or run with --scaffold. Nothing checks that either still runs the gate. The harness's pre-commit verify skill skips docs-only changes, so nothing native runs this gate, and a PreToolUse hook is the harness's own way to make the local run hold.
Receipts: `docs/handbook/docs.md#run-the-docs-gate-before-pushing-and-in-the-build`

## Give every rule file a paths list whose first segment resolves

Give every rule file a `paths:` list, and make each glob's first segment resolve on disk; the one exception is the list of rule headings render writes beside the vendored rules, which has none so it loads in every session. A glob resolving to nothing means the rule never loads, so it rots with no warning.
The harness loads a rule with no `paths:` at launch at project-instruction priority, loads one whose frontmatter fails to parse as if it had none, and gives no warning when a glob matches no file, so this check is the only signal. A rule that must hold in every session, or survive compaction, belongs in the root file; everything else gets scoped.
Anchor: `npm run check:docs` validates each rule file's frontmatter and fails on a missing or unresolvable glob.
Receipts: `docs/handbook/docs.md#give-every-rule-file-a-paths-list-whose-first-segment-resolves`

## Put a fact where its litmus test says it belongs

Give working rules, a runbook, strategy, the changelog, reference, and orientation each their own document (the README for a landing human, the archive for a dated observation), restating neither the code nor the manifest, and index a reference set with a start-here pointer; say outright when a method doc is meant to be copied, and keep its worked examples: moves transfer, tables do not.
Route auto memory by the same test: personal working preferences and collaboration feedback stay there, and a fact that would be true and needed for another person or machine belongs in the repo.
Keep the four documentation modes apart (tutorial, how-to, reference, explanation); a document trying to be all four serves none.
Give a work stream's state one home and link to it from the others instead of copying it, since copies of fast-changing state drift.
Anchor: none (because routing is a judgment call: a gate can measure a file's length, not whether a fact is in the right file); the harness's routing guidance and its checkup's cuts cover instruction files, so routing the README, changelog, and archive is this repo's requirement.
Receipts: `docs/handbook/docs.md#put-a-fact-where-its-litmus-test-says-it-belongs`

## State a rule as imperative, why, anchor, receipts

Write each rule as an imperative heading that is itself the rule, then a one-clause why, then the line naming what enforces it, then a pointer to its receipt. A reader who disagrees needs the why and the evidence in front of them, or the rule gets worked around, not revised.
Cite a receipt by its quoted heading so the pointer survives a reorder, and title each archive entry as a one-line lesson so it reads as a claim, not a filename.
Pitch each rule at the right altitude: specific enough to act on, general enough to leave judgment open. End every rule file with a `## Don't` section, and keep em dashes out of prose. The README always gets the scan, and any website or knowledge base people read, public or internal to a team, is detected by default; `modules.docs.config.emDash.paths` adds more, `exclude` removes a file with its reason, and `detect: false` turns detection off. Agent-facing files and verbatim records stay out.
The why and the Anchor line are what the harness's prompt audit looks for when it judges a prohibition by its provenance and an instruction by whether anything enforces it; keep each `## Don't` line the negative of a rule above, so it inherits that rule's reason instead of reading as a bare ban.
Anchor: `npm run check:house` (shape) requires an imperative heading, an `Anchor:` line per rule, a `## Don't` section, and no em dash in any file `modules.docs.config.emDash` puts in scope.
Receipts: `docs/handbook/docs.md#state-a-rule-as-imperative-why-anchor-receipts`

## Move dates, names, and measured numbers out of rule prose

A rule that needs a date, a name, or a measured number to state itself is history wearing a rule's clothes. Move the evidence to the archive; leave the rule, the part that must survive the next change.
Keep tuned constants in code and reference them by name from the docs; a threshold copied into prose reads as a rule and goes stale with nothing to catch it.
A pinned figure is the one exception, not a stale one: its as-of date is part of the claim, so it travels with the figure, never the rule.
The harness's prompt audit flags volatile specifics and a one-session lesson written as a permanent rule, but only when run and only as a proposal; the shape check makes the same test a gate on every commit.
Anchor: `npm run check:house` (shape) fails a date-like or percent-like token in rule prose.
Receipts: `docs/handbook/docs.md#move-dates-names-and-measured-numbers-out-of-rule-prose`

## Keep files under budget, and raise a ceiling only with a written reason

The harness warns at startup and in its status view when an instruction file passes its recommended length or the loaded set passes a combined limit, skips a file that loads at launch past its hard size cap, and gives one that loads on demand only its start past a smaller per-file limit; it never holds a file down, so hold every document to its own ceiling: root file, rule files, README, skill bodies, handbook chapters. The Claude Code docs say a file over 200 lines "may reduce adherence", and every loaded line costs context on each read.
Give a doc that a rule tells sessions to read at start a `lengthLimits` entry with `bytes` as well as lines, and give a paragraph rewritten every session a stated size, since line counts miss long lines and "short" alone does not hold.
The ceiling tightens on its own whenever a file shrinks, so the budget ratchets down with the work, not renegotiated.
Raising a ceiling takes an entry naming the path, the old and new limit (the old must be the file's ratchet entry, or its configured limit when it has none, so a raise is spent once the file tightens), the reason, and the date decided, so it argues for itself in the diff, not as a quiet edit; it takes effect on its own, with no flag to run.
Anchor: `npm run check:house` (lengths and ratchet), with each raise validated against the manifest schema, and `lengthLimits` accepts `{lines, bytes}`; lengths also warns, without failing, on a path-scoped rule or nested `CLAUDE.md` past the smallest on-demand limit (`ON_DEMAND_INSTRUCTION_MAX_CHARS` in `.house/check.mjs`).
Receipts: `docs/handbook/docs.md#keep-files-under-budget-and-raise-a-ceiling-only-with-a-written-reason`

## Cut, don't append, and trim on a fixed cadence

When you add to a document, trade something out; a file that only grows is one nobody reads to the end. Cut any paragraph that records something happened rather than changes what the next session does.
The harness proposes trims when asked and advises periodic review, but sets no cadence and lets a trimmed file grow back. Trim on a fixed cadence, looking across the root file and the rule files for a section to delete, and let the ratchet hold the floor. A pass that finds no candidate cuts nothing, since the harness's own audit holds that an empty diff beats a manufactured one, and the prompt to look is what does the work.
Know the bloat smells: a script walkthrough, a versioned stack list, a file-conventions list, three-level nesting, and example code that is not a workaround.
Prune on evidence too: a rule that keeps getting ignored means the file is too long; a question the file already answers means the phrasing is ambiguous.
Anchor: `npm run check:house` (ratchet) tightens on every shrink, so a trimmed file cannot quietly grow back.
Receipts: `docs/handbook/docs.md#cut-dont-append-and-trim-on-a-fixed-cadence`

## Split a file only when splitting narrows what loads

Split a topic only when the split makes a session load less. Two files that always load together are worse than one: identical context, plus a second place a rule can hide.
The harness loads an `@` import and a rule with no `paths:` at launch, so splitting into either narrows nothing; only a path-scoped rule, a nested instruction file, or a skill defers what loads, and a nested `CLAUDE.md` or a path-scoped rule over the harness's per-file limit for files that load on demand reaches Claude cut to its start, so keep each short enough that it arrives whole.
Pick the escape valve by what is squeezing: too many rules split into a path-scoped directory along a real axis (write-side, measurement, dated evidence), never size alone; too much history moves to the archive with one-hop links; a new subsystem starts as its own path-scoped file, not more of the root file.
When you do split, name the sibling and the structural blind spot it fills, then cross-reference it and say its rules are never restated here.
Take a path off a rule only when its text guides no work on that file, checking each file that loses the rule against the rule's sentences; the checker cannot see a rule that stopped loading where it guides, so send a refuter over any narrowing, and give each file a split creates its own `## Don't`, which the shape check requires.
Resolve a co-load collision in order: narrow the colliding module's path slot in `house.json`, tighten this repo's own `paths:`, trim what loads together, and only then raise `maxCoLoadLines`, with a dated `coload-ceiling` deviation carrying the new number as `ceiling`; the summed bytes are a growth budget `house render --apply` records in `ratchet` as `coload:bytes`, exceeded only with a `ratchetRaises` entry.
Anchor: `npm run check:house` (co-load) caps the summed lines and holds the summed bytes to that record for every rule whose `paths:` match one file, reporting each colliding rule set once, and (manifest) refuses a raised ceiling with no deviation.
Receipts: `docs/handbook/docs.md#split-a-file-only-when-splitting-narrows-what-loads`

## Opt a point-in-time doc out with a file-level reason

Scan the archive tier by default: a repo's docs are checked for drift unless it says otherwise. Opt a point-in-time document out at file level with its reason in the marker: a day-captured survey, a superseded design doc, a spec with deliberate forward references. Stale names there are a record, not a bug; never fix one.
Set `scanArchive: false` in `house.json` to keep a repo's prior opt-in posture (an archive tier excluded wholesale, not marked file by file) instead of scan-by-default; this is a real difference in what gets caught, so say plainly which posture it runs.
The file-level marker covers drift only; the em-dash scan ignores it, so a verbatim record keeps its punctuation through a `modules.docs.config.emDash.exclude` entry with its reason.
Open such a file with its contract: read each entry as an observation from its date, and keep the rule it taught in the rule file. Head a superseded doc with a banner naming what happened instead of deleting it, and state the supersession inside the new doc.
Treat a closed cycle the same way: a new cycle is a sibling directory, never an in-place edit, and resolution fails closed on a missing set.
Say honestly when a repo has no archive yet; the first is created when a domain earns it. Maintainer notes belong in block-level HTML comments, which the harness strips from a CLAUDE.md file before context but keeps inside a code block and in any file opened with the Read tool, so write those for that reader.
Anchor: `npm run check:docs` honors the `scanArchive` flag and the file-level and per-line ignore markers, reads a marker's reason after the colon, fails on a file-level opt-out with no reason, and warns, without failing, on an excluded doc that never opted out; a marker's reason runs to its closing `-->`, so an angle bracket inside the reason is part of the reason, and a marker with no closing `-->` opts nothing out.
Receipts: `docs/handbook/docs.md#opt-a-point-in-time-doc-out-with-a-file-level-reason`

## Don't document a command that does not exist

Never write a command, script, path, or environment variable into a document before it exists. A README telling you to run a missing command is worse than a short one; the reader spends trust before time.
The harness's prompt audit flags a command or file that does not exist in instruction files when someone runs it; the gate carries that check to the README, the changelog, and every scanned doc, on every commit.
Before opening a docs pull request, walk each documented command against the repo's script list and hooks, and fix any contradiction in the same pull request instead of filing it.
Mark a deliberately archival command inline with its reason, so a later reader reads it as history, not drift.
Anchor: `npm run check:docs` resolves each `npm run <name>` and each bare script token against the repo's script list.
Receipts: `docs/handbook/docs.md#dont-document-a-command-that-does-not-exist`

## Ship the docs and changelog edit in the same PR as the change

When a change adds or renames a script, an env variable, an endpoint behavior, or a maintenance step, its docs edit ships in the same pull request; one opened afterward drifts. Say in the body that you checked when no edit was needed, and ship every artifact produced, including ones the script's own instructions forget.
A hosted reviewer, where it runs, flags a change that breaks a CLAUDE.md rule but never blocks the merge, so the template's binary is what holds it.
A standalone docs pull request is fine with no code change at all; skills follow the docs workflow, not a code deploy.
Log in the changelog only what the audience would notice, by hand, under an unreleased heading in reverse-chronological dated sections; refactors, infra, and silent fixes live in git history.
When two open pull requests would add entries at the same position of an append-style document, land the second one's entries after the first merges, and say in its description that they are still owed. The entries still ship in that pull request; only their timing moves.
Open a change entry by saying plainly whether the substance moved, then what changed and what is open. When a no-op refactor turns up a real bug, split it out as a correction, not buried in the cleanup.
Anchor: the pull-request template's docs-check binary, plus `npm run check:docs` as a step in the pull-request workflow.
Receipts: `docs/handbook/docs.md#ship-the-docs-and-changelog-edit-in-the-same-pr-as-the-change`

## Don't

Don't leave a claim unanchored when a real token exists, and don't invent one; generalize instead.
Don't let a rule file become an incident log.
Don't split a topic that reads as one.
Don't use an em dash on a surface `modules.docs.config.emDash` covers, and don't widen its `exclude` list without stating the reason beside it.
Anchor: `npm run check:house` (shape) requires this section in every house rule file.
