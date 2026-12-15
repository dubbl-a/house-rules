---
status: accepted
date: 2026-12-15
---

# Render an always-loaded list of rule headings beside the path-scoped rules

## Context and problem statement

Every vendored rule carries a `paths:` list (ADR 0007), so Claude Code loads it only when a
session reads or writes a file its globs match. For a new file that is after the decision the
rule was meant to shape, and for an action that touches no file it is never. Codex and Gemini CLI
already get a list of rule headings through the `AGENTS.md` block (ADR 0015); Claude Code got only
`.house/INDEX.md`, which nothing loads. This record decides how a Claude Code session learns which
house rules exist before it reads a matching file.

## Decision drivers

* The measured effect, on issue #810 (five tasks, ten runs each): path-scoped rules alone passed
  20 of 50 sessions on Opus 5.5 and 14 on Sonnet 5.5. With this list beside them, rendered as it
  ships, 41 and 40 passed. The same list in a root `CLAUDE.md` scored 41 and 40, after one grader
  fault was corrected.
* Render never edits an adopter's own `CLAUDE.md`; the files it owns are the vendored tree, the
  checker, and the lock.
* The list has to reach a session wherever the repo is opened, a cloud session included, without
  the plugin being installed there.
* One copy of each rule's text, so the list can only name rules, never restate them.
* Claude Code's memory page (https://code.claude.com/docs/en/memory): "Rules without paths
  frontmatter are loaded at launch with the same priority as .claude/CLAUDE.md."

## Considered options

* **A. A managed block inside the root `CLAUDE.md`**, the shape ADR 0015 uses for `AGENTS.md`.
* **B. A SessionStart hook that prints the list.**
* **C. A one-line pointer in the root file to `.house/INDEX.md`.**
* **D. A managed rule file with no `paths:`, `.claude/rules/house/all-rules.md`, rendered from
  the plan.**

## Decision outcome

Chosen option: "D: a managed rule file with no `paths:`", because it carries the tested text into
every session through the harness's own loader without render touching a file the adopter owns.

`house render` builds the list from the rule entries of its plan, so it names exactly the rule
files this repo renders: one `### <file>` line per file, then one bullet per `## ` heading in file
order, the bare `Don't` heading left out, under the tested sentence "Each line is a rule this repo
follows. The full text is in `.claude/rules/house/`." It is managed like any vendored file:
locked with `kind: "rules-list"`, re-rendered, tamper-checked, refused on a hand edit, removed by
`disable` and `uninstall`, and swept when no rule remains. It is on by default; `"rulesList":
false` in `house.json` turns it off, and the schema and the manifest family accept only a boolean.

It is not a rule. The checker exempts it from the `paths:` check, the anchor scan, the shape
family, the length limits and the co-load sums, and only where the lock records an entry of kind `rules-list` at that
path, so the same file written by hand, or any other rule file with no `paths:`, still fails. It
stays out of `.house/INDEX.md`, the `AGENTS.md` block, and every rule count. The docs and
claude-code rules that require a `paths:` list name it as their one exception.

Co-load: the list is reported beside the co-load sets, as an info line with its lines and bytes,
and not counted in them, neither against `maxCoLoadLines` nor in the `coload:bytes` record. It is
a fixed overhead every session pays, not a collision the adopter resolves by narrowing a slot,
and counting it would have put five of the six adopters over their 400-line ceiling on the day it
shipped (table below). No length limit holds it either, the `.claude/rules/house/*.md` limit
included, and render records no ratchet for it, since the adopter cannot trim a generated file;
the same lock identity exempts it, so a hand-written rule over that limit still fails. Its size
shows only in the co-load info line, and the way to drop the cost is `"rulesList": false`.

### Consequences

* Good, because a session starts knowing every house rule's name and where its full text lives,
  in a file the plugin need not be installed to deliver.
* Good, because the adopter's `CLAUDE.md` stays theirs, and the list cannot drift from the rules:
  render writes both from one plan, and the lock holds it to its hash.
* Bad, because every session pays for it: 104 to 155 lines, 6.1 to 8.8 KB, across the adopters.
* Bad, because the co-load ceiling no longer bounds everything that loads on a path; the info
  line is the only place the list's share shows.
* Bad, because a heading does not always carry the rule: on Sonnet the docs rule still passed 0 of
  10 with the list, on a task where Opus passed 10 of 10 (issue #811).

### Confirmation

`tests/cli-house.test.mjs` pins the list's exact text for a fixture plugin, the off switch, the
sweep on `disable`, its removal by `uninstall`, and an idempotent re-render;
`tests/check/rules-list.test.mjs` pins the exemption by lock identity, the failure of the same
file and of a hand-written rule with no `paths:`, tamper on a hand edit, and the manifest check;
`tests/check/consumer-render.test.mjs` renders a consumer with the real modules and requires a
clean check.

## Pros and cons of the options

### A. A block inside `CLAUDE.md`

* Good, because it scored the same as D in the measurement.
* Bad, because render would edit a file the adopter owns and loads every session, with markers
  to reserve and a hand edit to attribute, for no load the harness does not already give D.

### B. A SessionStart hook

* Good, because nothing is written into the repo.
* Bad, because a cloud session installs no plugin a repo or local setting declares, so the hook
  does not run there, and an untrusted or disabled plugin skips it silently.

### C. A pointer to `.house/INDEX.md`

* Good, because it costs one line.
* Bad, because a pointer arm scored 36 of 50 on Opus and 23 on Sonnet on issue #810, below the
  list on both, since a session has to open the index before it knows a rule's name.

### D. A rule file with no `paths:`

* Good, because the harness loads it at launch at project-instruction priority, in every session
  that loads the project's rules.
* Bad, because it is the one file the `paths:` rules must exempt, by lock identity.

## More information

The measurement's limits: two models, five rules chosen because they respond, headless one-task
sessions, and small fixture repos whose root file holds no other text. The figures and the grader
correction are in `research/ablation/2026-12-15-native-load.md`, and issue #810 holds the plan posted
before each run.

Size, measured 2026-12-15 by rendering this change into a scratch clone of each adopter in
`.github/workflows/adopter-preflight.yml`, with the list on and off; every check passed with zero
findings both ways, the same as before render.

| Adopter | List lines | List bytes | Rules listed | Worst co-load set (ceiling 400) |
|---|---|---|---|---|
| adopter-1 | 153 | 8700 | 125 | 386 |
| adopter-2 | 121 | 7086 | 99 | 387 |
| adopter-3 | 138 | 7787 | 114 | 396 |
| adopter-4 | 155 | 8750 | 127 | 395 |
| adopter-5 | 104 | 6123 | 86 | 293 |
| adopter-6 | 134 | 7820 | 110 | 379 |
| this repo | 125 | 7382 | 102 | |
