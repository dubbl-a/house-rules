---
status: accepted
date: 2026-12-20
---

# Author the root instructions in AGENTS.md, and import them from CLAUDE.md

> The paragraph "Both rule lists stay" and the consequence that names issue #883 superseded by [0030](0030-list-each-rule-name-once-where-claude-md-imports-agents-md.md) on 2026-12-25. Retained because the rest stands.

## Context and problem statement

A repo that works in Claude Code and in another agent has two root instruction files with no shared
author. Claude Code reads `CLAUDE.md` and ignores `AGENTS.md` where a `CLAUDE.md` exists; Codex reads
`AGENTS.md` and never reads `CLAUDE.md`. Written twice, the repo's own rules drift apart, and the
drift shows only when one agent misbehaves. ADR 0015 gave other agents the house-managed block in
`AGENTS.md`, and left the repo's own text where it was, in `CLAUDE.md`, which those agents never see.
Where should a repo that targets another agent write its own root instructions?

## Decision drivers

* The repo's own rules exist once, so they cannot disagree between agents.
* Claude Code keeps what only it can act on, and loses nothing it loads today.
* The checks that read the root file by the name `CLAUDE.md` keep checking it after the text moves.
* The block's pointer to the rule files should use what the package already ships, not a second
  matcher.

## Considered options

* **A. Leave the text in `CLAUDE.md` and add an `AGENTS.md` line saying "read CLAUDE.md".**
* **B. Render a copy of `CLAUDE.md` into `AGENTS.md`.**
* **C. Name `CLAUDE.md` in Codex's `project_doc_fallback_filenames`.**
* **D. Make `AGENTS.md` the authored root file, and make `CLAUDE.md` a title, an `@AGENTS.md` import,
  and only the lines that apply to Claude Code alone.**

## Decision outcome

Chosen option: "D", because it is the only option that keeps one copy of the repo's rules, is read
natively by both agents, and needs no setting on the user's machine.

When a repo's `targets` names another agent, `AGENTS.md` holds the repo's own instructions above the
house-managed block, and `CLAUDE.md` imports it with an `@AGENTS.md` line (Claude Code expands an
import and loads it with the file that names it, and its docs list a `CLAUDE.md` that imports
`AGENTS.md` as a supported combination). The checker follows the import: `node .house/check.mjs`
reads `AGENTS.md` outside the managed block for the rules-table drift check, the TODO scan, and the
`CLAUDE.md` length budget. The budget counts the authored lines, `CLAUDE.md` plus `AGENTS.md` outside
the block, and its warning names both files. The block is left out because it is generated: a warning
about its lines would name nothing the repo can trim. An `AGENTS.md` that a `lengthLimits` entry
covers, by exact key or by glob as the per-file loop matches, is measured there and left out of the
`CLAUDE.md` count, so it is never reported twice. Without the import the three checks read
`CLAUDE.md` alone, as before.

The block's line for other agents now sends them to `node .house/check.mjs --coload-for <path>`,
which lists every rule file that loads on a path, the repo's own included. Where render vendors the
git-hook floor for a `branchPolicy` of "pr", it also sends them to `node .house/check.mjs --floor-status`
before a first commit, to tell the user if it prints `floor: NOT ARMED`, because that floor (ADR 0013)
is what holds the branch policy where no native hook exists. Without a vendored floor the command
prints NOT ARMED on every machine, so the line is not written.

Both rule lists stay. The block omits the `claude-code` module's headings, which another agent cannot
act on, so `.claude/rules/house/all-rules.md` still carries them for Claude Code.

### Consequences

* Good, because a repo's rules live once and both agents read them.
* Good, because a stale table row, a TODO and an over-long root file are still caught after the move,
  and are reported under the file and line they are in.
* Good, because the other-agents line uses the matcher Claude Code's own loading is judged by, so the
  two cannot name different files.
* Bad, because a repo must keep the `@AGENTS.md` line; remove it and the three checks fall back to
  `CLAUDE.md` alone with no message, though Claude Code stops loading the text too.
* Bad, because Claude Code loads the whole imported file, block included, so an importing repo's
  sessions load the block's headings in addition to `all-rules.md`, which already lists most of them.
  In this repo the root files went from 11 lines (`CLAUDE.md` alone) to 127 (`CLAUDE.md` 5 plus
  `AGENTS.md` 122, 111 of them the block). Issue #883 tracks removing the repeat.
* Bad, because another agent still loads a rule only when it runs the matcher, as in ADR 0015.
* Bad, because the import line is recognized by its token, outside fenced code and code spans, not by
  a Markdown parser.

### Confirmation

`tests/check/agents-import.test.mjs` runs the real checker with and without the import, for each of
the three checks, and with a TODO-like and a table-like line inside the managed block.

## Pros and cons of the options

### A. An AGENTS.md line saying "read CLAUDE.md"

* Good, because nothing moves.
* Bad, because it depends on the agent following the line, for the one file every session should
  load, and a Claude-only line is then read by an agent that cannot act on it.

### B. A rendered copy of CLAUDE.md inside AGENTS.md

* Good, because both files would be complete.
* Bad, because the text exists twice, with a render step to keep the copies equal, which is the
  drift this record exists to remove.

### C. Codex's `project_doc_fallback_filenames`

* Good, because Codex could read `CLAUDE.md` unchanged.
* Bad, because it applies only where `AGENTS.md` is absent, and the block makes one present in every
  repo that targets Codex; it is also a setting on each user's machine, not in the repo.

### D. AGENTS.md authored, CLAUDE.md importing it

* Good, because there is one copy, read by both agents.
* Bad, because the checks must follow the import, which is the code change this record covers.

## More information

Receipts: https://code.claude.com/docs/en/memory for `@path` imports, which skip code spans and
fenced blocks, and for the `CLAUDE.md` that imports `AGENTS.md`; https://agents.md for the format.
[ADR 0015](0015-other-agents-get-an-agents-md-block.md) is the block this record builds on and
[ADR 0013](0013-branch-policy-enforced-by-git-hooks-not-command-text.md) the floor it points to.
