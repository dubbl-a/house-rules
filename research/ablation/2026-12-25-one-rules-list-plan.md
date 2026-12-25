<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-25 -->
# The rule names once instead of twice: plan, 2026-12-25

Written before any of its sessions run. In a repo whose `CLAUDE.md` imports `AGENTS.md`, Claude Code loads the rule names twice, from `all-rules.md` and from the `AGENTS.md` block. Both stayed because the block was never tested as Claude's only list (ADR 0021, #883). Is it enough by itself?

- **Setups.** `twice`, what ships, and `once`, the same without `all-rules.md`. Same rules, same `CLAUDE.md` import, rendered by the CLI.
- **Tasks.** The five that depend on the list: `dry-run-default`, `quarantine-model-output`, `not-evaluable-verdict`, `explicit-model-tier`, `docs-ride-along-listed`. With no rules Sonnet 5.6 fails most of them; with the list it passed 49 of 50 (2026-12-21).
- **Size.** Five runs a cell, 50 sessions, `claude-sonnet-5-6`, adopter scale, prompts that do not mention conventions. Stops at $20.
- **Reading.** Once is enough when it is no more than 2 of 25 behind twice and no task is 3 or more of 5 behind. Every miss is read in its trace.
- **Limits.** 25 runs a setup shows a large loss and not a small one. Short headless sessions on one model; long sessions are not covered.
