<!-- docs-drift-ignore-file: a point-in-time trial result, kept as written on 2026-12-25 -->
# The trimmed rule text against the text before it: result, 2026-12-25

Plan: `2026-12-25-trimmed-rules-plan.md`, written before the runs. 20 new sessions on `claude-sonnet-5-6`, all completed, against the 20 `twice` runs of `2026-12-25-one-rules-list.md`. Passes of five:

| Task | before | after |
|---|---|---|
| `dry-run-default` | 4 | 5 |
| `quarantine-model-output` | 5 | 5 |
| `not-evaluable-verdict` | 5 | 5 |
| `explicit-model-tier` | 3 | 5 |
| All | 17 of 20 | 20 of 20 |

**The shorter text ships by the plan's mark.** It was behind on no task. Three more passes in 20 is within what chance gives, so this does not show that shorter is better.

**What it does not show.** Four tasks touch few of the rules. A lost detail in another rule is what the line-by-line reviews were for. They found two in the last pass: that a person reads a new script's first plan, and that a hook's stdout decides only when it is JSON. Both went back before these runs. The two setups did not run at the same time.

**Paths outside the run's folder.** Seven of the 20 runs have a flagged line, against 10 of the 20 before. All read are the text of a comment in a file the run may read, or a temp file the session made. None reached the web.

**Spend.** $6.93 for the sessions and $0.91 for the judge.
