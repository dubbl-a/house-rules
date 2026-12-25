---
status: accepted
date: 2026-12-25
---

# List each rule name once where CLAUDE.md imports AGENTS.md

## Context and problem statement

Under [ADR 0026](0026-author-the-root-instructions-in-agents-md-and-import-them-from-claude-md.md), an importing repo's Claude Code sessions load most rule names twice: from the `AGENTS.md` block and from `all-rules.md`. Should both stay?

## Decision drivers

* Every rule name still loads.
* Other agents read the block, so it does not change.

## Considered options

* Keep both lists.
* Drop `all-rules.md`.
* Cut `all-rules.md` to the names the block leaves out.

## Decision outcome

Chosen option: "Cut", because each name then loads once and none is lost. It applies when render writes the block and root `CLAUDE.md` imports `AGENTS.md`, by the checker's test of the import.

The block alone passed 21 of 25 sessions against 22 with both lists, within the plan's mark (`research/ablation/2026-12-25-one-rules-list.md`). What ships is a superset of that form and was not itself run.

### Consequences

* Good, because repos without the import still load one full list.
* Bad, because removing the import leaves the block's names unloaded until the next render, and no check says so.

### Confirmation

`tests/cli-house.test.mjs` covers both forms. `tests/check/rules-list.test.mjs` pins the CLI's import test to the checker's.

## Pros and cons of the options

### Keep both lists

* Good, because nothing changes.
* Bad, because every session pays for the repeat.

### Drop the list

* Bad, because the block omits the `claude-code` names.

### Cut the list

* Good, because nothing is repeated or lost.
* Bad, because neither file is the whole set.

## More information

Issue #883.
