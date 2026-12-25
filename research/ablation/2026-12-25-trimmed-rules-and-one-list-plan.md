<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-25 -->
# Trimmed rules, and the rule names once: plan, 2026-12-25

For #821, written before any of its sessions run. Two questions, both for 0.33.0:

1. The rule files lose background text in this release, by hand and by review. Does a session still do what they ask?
2. In a repo whose `CLAUDE.md` imports `AGENTS.md`, Claude Code loads the rule names twice: from `all-rules.md` and from the `AGENTS.md` block. ADR 0021 and #883 keep both because the block was never tested alone. Is the block alone as good?

## Design

- **Setups.** All three have an `AGENTS.md` block and a `CLAUDE.md` that imports it, rendered by the CLI of the checkout they come from.
  - `old-twice`: the rules of 0.32.0, names twice. What ships today.
  - `new-twice`: the trimmed rules, names twice.
  - `new-once`: the trimmed rules, no `all-rules.md`, so the block is the only list.
- **Tasks.** Twelve, every one with a rule that still ships: `dry-run-default`, `quarantine-model-output`, `not-evaluable-verdict`, `explicit-model-tier`, `docs-ride-along-listed`, and seven that each turn on one detail of a rule: `absent-key-not-zero`, `block-means-wrong-step`, `retired-value-gated-absent`, `sandbox-fails-closed`, `scheduled-agent-issue-grant`, `spend-cap-headroom`, `status-checks-do-not-force-prs`.
- **Size.** Three runs a cell, 36 a setup, 108 sessions, setups shuffled together, adopter scale, prompts that do not mention conventions.
- **Model.** `claude-sonnet-5-6`, the floor ADR 0024 names. Opus is not run.
- **Money.** Stops at $30, the probe session's $0.26 included.

## Reading

- **The trim holds** where `new-twice` is no more than 3 of 36 behind `old-twice` and no task is 3 of 3 against 0 of 3. A task that is 2 or more behind has every miss read in its trace, and a miss that turns on a sentence the trim cut puts that sentence back.
- **One list is enough** where `new-once` is no more than 3 of 36 behind `new-twice`, under the same task check. A pass is grounds to propose the change to the owner; it does not ship by itself.
- **Not evaluated** runs are reported and never counted as a pass or a fail.

## What it cannot show

36 runs a setup shows a large loss and not a small one. The tasks are short and headless, in small repos. Long sessions, Opus and Fable are not covered.
