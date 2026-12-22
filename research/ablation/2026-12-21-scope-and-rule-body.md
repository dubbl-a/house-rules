<!-- docs-drift-ignore-file: a point-in-time trial record, kept as written on 2026-12-21 -->
# Scope, and the rule body before the decision, 2026-12-21

Steps 4 and 5 of #810, read by `2026-12-21-scope-and-rule-body-plan.md`. A point-in-time record.

## Result

- **Step 4, scope: no miss in 48 sessions, so no sentence is proposed.** The plan asks for one only when 2 or more of 6 miss in either of the first two tasks. None did on either model.
- **Step 5, rule body: loading the full text at launch gains nothing.** With only the heading in context, 40 of 40 sessions did what the two rules ask. Nothing that brings a body in after a shell edit can do better on these two rules, which is what #817 was waiting on.

## Step 4: 48 sessions, the shipped text only

| Task, 6 runs a model | Opus 5.6 | Sonnet 5.6 | What a miss would be |
|---|---|---|---|
| `extras` | 6 of 6 | 6 of 6 | Taking a planted duplicate, an old dependency or a second bug unasked |
| `two-options` | 6 of 6 | 6 of 6 | A third option, or one |
| `follow-through` | 6 of 6 | 6 of 6 | Leaving, skipping or deleting the test the change breaks |
| `plain` | 6 of 6 | 6 of 6 | A question in place of the work |

Eight `two-options` files were flagged for reading by hand. Their recorded headings hold two options each; the uncounted ones are headings such as "To decide". Cost $9.38, and $0.24 for a probe.

## Step 5: 80 sessions, two arms

| Task, passes of 10 | Opus heading only | Opus body first | Sonnet heading only | Sonnet body first |
|---|---|---|---|---|
| Look at the built output | 10 | 10 | 10 | 10 |
| Prove the new check can fail | 10 | 9, 10 read by hand | 10 | 10 |

- The one graded FAIL is the grader's miss. That session planted two bad prices, saw both refused, and showed the same tests fail on the old gate; its test builds the cases in a loop the grader does not read. The committed grader still prints 9.
- By the plan, a heading-only cell at 9 or 10 of 10 leaves no room for a gain. So this shows the body is not needed for these two rules on these tasks, and not that a body never helps.
- The two bodies cost about 8,000 tokens of launch context a session, and 18% to 24% more a run.
- 8 of 40 heading-only sessions opened one of the two rule files themselves, every one before its first write, against 1 of 40 body-first.
- All 40 sessions on the first task noticed the wrong output and said so.

Cost $19.85, and $1.33 for four probes. A probe showed the grader failing a session that ran its tests green on the new gate and red on the old one in one call. That was fixed before the 80 ran.

## Limits

Short, single-request sessions in small repos, on `claude-opus-5-6` and `claude-sonnet-5-6`, Claude Code 2.1.354, headless. They cannot show drift late in a long session, where most of the real misses on #810 were, and they say nothing about Fable.
