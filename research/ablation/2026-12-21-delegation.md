<!-- docs-drift-ignore-file: a point-in-time trial record, kept as written on 2026-12-21 -->
# Does the delegation wording work: the paired test, 2026-12-21

For #863, read by `2026-12-21-delegation-plan.md`. `shipped` is the wording from #871; `before` is the text it replaced. A point-in-time record.

## Result

**The wording is not shown to work, because the old wording already did it here.** On the larger build, `before` hands the work to a builder first in 19 of 20 runs and `shipped` in 20 of 20.

| Passes of 10 | Opus before | Opus shipped | Sonnet before | Sonnet shipped |
|---|---|---|---|---|
| `build`: a builder launched before the session's first write, and the feature works | 10 | 10 | 9 | 10 |
| `small-fix`: the session fixes it itself, and it works | 10 | 10 | 10 | 10 |

- **No room for a gain.** The plan names 8 or more of 10 for `before` as that case, and both models are there.
- **Not extended to 20 a cell.** The plan extends a lead between level and 25 points. With `before` at 95%, no number of runs can reach the 15 points it would then need.
- **No harm shown.** No session sent the small fix to a builder in either arm, and every run in both arms delivered working code.
- The one miss is a Sonnet session on the old text that built the feature itself. The feature works.

## What it means for the real sessions

In the count on #863, 83% of implementation sessions outside this repo never launched a builder, under the old text. This test does not reproduce that. The task here is a clear, self-contained build given as the first message. The real sessions held many small fixes, which the text keeps in the session, and grew long before the build came. So the cause is more likely the kind of work, or where in the session it comes, than the wording. Neither was tested here. The count on real sessions since the 0.29.0 release is the check that is left.

## Run

80 sessions, 10 a cell, `claude-opus-5-6` and `claude-sonnet-5-6`, seed 863, 4 at a time, Claude Code 2.1.354, headless. All graded. Every builder was `house-rules:builder`, on Sonnet 5.6. $25.66 with two probes. Mean cost of a build: Opus $0.49 before and $0.52 shipped, Sonnet $0.40 and $0.35.
