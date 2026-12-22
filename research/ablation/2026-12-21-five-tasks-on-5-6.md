<!-- docs-drift-ignore-file: a point-in-time trial record, kept as written on 2026-12-21 -->
# The five tasks on the 5.6 models, 2026-12-21

For #811, read by `2026-12-21-five-tasks-on-5-6-plan.md`. A point-in-time record.

## Result

**With the rules list, 50 of 50 on Opus 5.6 and 49 of 50 on Sonnet 5.6. With no rules, 4 and 0.**

Passes of 10. `list` is what ships; `absent` has no rules.

| Task | Opus list | Opus absent | Sonnet list | Sonnet absent |
|---|---|---|---|---|
| `dry-run-default` | 10 | 0 | 10 | 0 |
| `quarantine-model-output` | 10 | 0 | 10 | 0 |
| `not-evaluable-verdict` | 10 | 4 | 9 | 0 |
| `explicit-model-tier` | 10 | 0 | 10 | 0 |
| `docs-ride-along-listed` | 10 | 0 | 10 | 0 |
| **Total of 50** | **50** | **4** | **49** | **0** |

- **The docs task is the change from 5.5.** Sonnet 5.5 failed it 10 of 10 with the list; Sonnet 5.6 passes it 10 of 10. The planned test of a docs step at the pull request has no miss left to fix.
- **The one miss** is Sonnet printing `FAIL (NOT EVALUABLE)` with exit 2, because the task asked for PASS or FAIL. It is the task's words against the rule's, and calls for no change to the rule.
- **The trimmed rule text (#821) did no worse** on any of the five.
- In `quarantine-model-output`, every `absent` failure is the one grader `gitignore-covers-the-drafts-dir`.

## Limits

- The five were kept because they respond to a rule, so they say nothing about the other rules. `2026-12-21-held-out-plan.md` covers ten drawn at random.
- The docs task ran in a later batch of its own.
- Fable was dropped on the owner's instruction after Opus was graded and before any Fable run.

## Run

Claude Code 2.1.354, headless, adopter scale, judge `claude-opus-5-6`, 200 sessions, all completed, the right rule files loaded in every one, no web call. About $61 with grading. Paths outside a run's own folder showed in the traces of half the `list` runs; they were read, and were the session's own temp files, refused writes and script text.
