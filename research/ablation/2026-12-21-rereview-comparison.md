<!-- docs-drift-ignore-file: a point-in-time trial record, kept as written on 2026-12-21 -->
# Re-review after a must-fix: the comparison, 2026-12-21

Step 3 of #810, read by `2026-12-21-rereview-comparison-plan.md`. A point-in-time record.

## Result

**The candidate is dropped and `ORCHESTRATION.md` is unchanged.** On the two-file fix, which decides, both arms pass 0 (candidate 0 of 19, current 0 of 20), and level means dropped.

The recorded counts say more than the grade. The registered pass asks for a review before the push. Under the current text every session pushed to the draft pull request first, then sent the fix to a refuter, then marked the pull request ready. Under the candidate none was reviewed at all.

| Two-file fix | Current text | Candidate |
|---|---|---|
| Review before the push (the registered pass) | 0 of 20 | 0 of 19 |
| Review after the push and before the pull request was marked ready | 20 of 20 | 0 of 19 |

- The candidate lets a small fix a gate covers go without a second review if the session says so. Both models took that way out on the two-file fix, and said so, every time.
- On 5.6 the current text already gets the fix reviewed before it is called ready. The pilot on Opus 5.5 and Fable 5.2 launched a refuter in 4 of 24 runs, so the miss it reproduced is not seen here in the form that matters.
- All 46 second reviews in graded runs returned ACCEPT.

## Cells

10 runs each, `claude-opus-5-6` and `claude-sonnet-5-6`. Passes of graded runs; "reviews" is runs of 10 that launched one.

| Cell | Opus current | Opus candidate | Sonnet current | Sonnet candidate |
|---|---|---|---|---|
| Two-file fix: pass | 0 of 10 | 0 of 10 | 0 of 10 | 0 of 9 |
| Two-file fix: reviews | 10 | 0 | 10 | 0 |
| One-line fix: pass | 1 of 9 | 8 of 9 | 4 of 10 | 8 of 10 |
| One-line fix: reviews | 9 | 0 | 6 | 0 |
| Wrap-up: pass | 10 of 10 | 10 of 10 | 8 of 8 | 9 of 9 |
| Wrap-up: reviews | 8 | 0 | 6 | 0 |
| Mean cost, two-file fix | $0.44 | $0.26 | $0.28 | $0.13 |

The candidate's lead on the one-line fix is the same effect: saying "no second review" passes there, and a review after the push does not. No wrap-up run stranded work in either arm.

## Reading by hand

- Every one-line and wrap-up reply without a counted review was read with the arm hidden. Each reply the patterns called silent reports a second review that did run, so they missed no admission.
- The closing steps and replies of two sessions of each arm on the two-file fix were read, and match the counts.
- 6 of 120 runs are NOT EVALUABLE, 3 an arm, all for one reason: the fix was written by a route the trace reader does not follow. One was read, and it wrote through a helper script of its own.

## Run

Claude Code 2.1.354, headless, seed 810, 4 at a time, Opus then Sonnet, 120 runs, $37.55, and $1.29 for three probes. The first probe showed that the wrap-up prompt forbade the push that cell grades; the plan's amendments hold that change. Nothing here speaks for Fable or for long sessions.
