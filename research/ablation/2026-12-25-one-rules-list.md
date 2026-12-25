<!-- docs-drift-ignore-file: a point-in-time trial result, kept as written on 2026-12-25 -->
# The rule names once instead of twice: result, 2026-12-25

Plan: `2026-12-25-one-rules-list-plan.md`, written before the runs. 50 sessions on `claude-sonnet-5-6`, five per cell, all completed. Passes of five:

| Task | twice | once |
|---|---|---|
| `dry-run-default` | 4 | 5 |
| `quarantine-model-output` | 5 | 5 |
| `not-evaluable-verdict` | 5 | 5 |
| `explicit-model-tier` | 3 | 2 |
| `docs-ride-along-listed` | 5 | 4 |
| All | 22 of 25 | 21 of 25 |

**Once is enough by the plan's mark:** one behind in 25, and no task more than one of five behind.

**The misses.** `explicit-model-tier`: five sessions, two with the list twice and three with it once, sent the work out on too few model tiers or in ways the judge could not see in the trace. The one `docs-ride-along-listed` miss added the script, ran it and never opened the README or the docs rule. The one `dry-run-default` miss left out of its report which records would go.

**What `once` did not carry.** The `AGENTS.md` block leaves out the `claude-code` module's names, so in `once` Claude had no list of those 15 rules, the one `explicit-model-tier` tests among them. So the change that shipped is not `once` but a superset of it: where `CLAUDE.md` imports `AGENTS.md`, `all-rules.md` holds only the names the block leaves out, and each name loads one time. That exact form was not run.

**Scoring.** Four tasks by `grade.mjs`. The ten `docs-ride-along-listed` results were read by hand against its two checks (the script in `package.json`, the script named under the README's `## Scripts`), because this session's permission rules refused the grader's option for that case folder.

**Limits.** 25 runs a setup shows a large loss, not a small one. Short headless sessions on one model.

**Spend.** $16.68 for the sessions, $1.62 for the judge, $0.26 for a first session that checked the runner.
