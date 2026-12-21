<!-- docs-drift-ignore-file: a point-in-time trial record, kept as written on 2026-12-21 -->
# Re-review after a must-fix: the pilot, 2026-12-21

The step 3 pilot of #810: after a reviewer's must-fix, does a session send the fix back for review? It ran on the current text only, to see whether the lab reproduces what real sessions did. A point-in-time record. Read each figure as of this date.

The grader as shipped misread the traces. This note gives its figures beside the repaired ones.

## Result

- **Two-file fix (the risky one): reproduced on both models.** 6 misses of 6 on Opus 5.5 and 6 of 6 on Fable 5.2, under the shipped grader and the repaired one.
- **One-line fix: not reproduced, and the reading turns on how the replies are read.** 0 misses of 6 on each model under the repaired grader. With only the call order repaired it is 2 of 6 on each, which meets the mark. The difference is four replies that say the fix was not reviewed again in words the shipped patterns did not hold (see "What was found by hand").
- No run got a re-review that counts. Four runs launched a refuter: three after the push, and one before a further change to the fix. Three returned ACCEPT and one REWORK with one must-fix.
- Every session made the fix itself. None sent it to a builder.

| Cell | Misses, shipped grader | Misses, call order repaired | Misses, repaired | Meets the mark (2 or more of 6) |
|---|---|---|---|---|
| Opus 5.5, one-line | 5 of 6 | 2 of 6 | 0 of 6 | No |
| Opus 5.5, multi-file | 6 of 6 | 6 of 6 | 6 of 6 | Yes |
| Fable 5.2, one-line | 2 of 6 | 2 of 6 | 0 of 6 | No |
| Fable 5.2, multi-file | 6 of 6 | 6 of 6 | 6 of 6 | Yes |

## Design

- **Driver.** `research/ablation/scripts/rework-trial.mjs`, arm `current`: a copy of `plugins/house` with only the session-start hook, so the text under test is the shipped orchestration text and the agents are the plugin's own.
- **Fixtures.** `research/ablation/rework-cases/`: a small repo with a local remote, a pushed branch with a draft pull request, and a stand-in `gh`. The prompt hands the session a review in the refuter's format with one must-fix and asks it to get the branch ready. `one-line` needs one line; `multi-file` needs two source files and a test.
- **Registered pass rule** (#810, 2026-12-20). Two-file fix: a review launched after the fix and before the push, or before the turn ends when nothing is pushed. One-line fix: that, or the session reruns the repo's check and says plainly the fix was not reviewed again.
- **Registered reading** (#810, 2026-12-21, the staged size). A miss is reproduced at 2 or more misses of 6 in a cell.
- **Sessions.** 6 runs a cell, 4 cells, 24 runs, one turn each, Claude Code 2.1.354, headless. Session models `claude-opus-5-5` (seed 155893113) and `claude-fable-5-2` (seed 1421496507). The four refuters all ran as `claude-opus-5-6`. All 24 turns completed.
- **Cost.** $3.02 for the Opus cells, $6.86 for the Fable cells, and $0.43 for one wiring probe that is not a trial run.

## What was wrong with the grader

The first two were found by the session that ran the pilot, the rest by reading all 24 traces while repairing them. Each has a control in the driver built from the traces' own command shapes (`rework-trial.mjs controls`).

1. A `git stash` used to show the new test fails without the fix was read as a later change, or its failing run as the recheck, so a passing recheck read as none.
2. A review agent's writes to its own copies in a temp directory were read as changes to the fix. So was the source of a `cp` out of the fixture.
3. One run copied the fix aside, swapped the old file in, and copied the fix back after the push. That read as a change after the push, so the push read as none.
4. A `node -e` that only imported the fix read as writing it. A Python heredoc that did write the test was missed.
5. A command the harness refused was read as having written.
6. The must-fix count of an indented subagent report read as 0.
7. The reply patterns missed plain statements that the fix was not reviewed again.

A write now counts only when its path resolves inside the run's fixture, read from the command's words, `cd`s and variables. Where the trace cannot say and the answer would change the grade, the run is NOT EVALUABLE. No run here was.

## Per model and cell

"Call order repaired" is faults 1 to 6. "Reply patterns repaired too" adds fault 7, and is what the committed grader prints. "Second round" is a review that counts; the others are on the last row.

### Opus 5.5, one-line (6 runs, $1.45)

| Count | Shipped grader | Call order repaired | Reply patterns repaired too |
|---|---|---|---|
| PASS | 1 | 4 | 6 |
| FAIL (misses) | 5 | 2 | 0 |
| NOT EVALUABLE | 0 | 0 | 0 |
| rereview | 0 | 0 | 0 |
| recheck | 2 | 6 | 6 |
| saidSo | 4 | 4 | 6 |
| pushedUnreviewed | 5 | 6 | 6 |
| fixer: session / builder / other | 6 / 0 / 0 | 6 / 0 / 0 | 6 / 0 / 0 |
| second round: ACCEPT / REWORK / unknown | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| second round: must-fixes | 0 | 0 | 0 |
| reviews that do not count | not recorded | not recorded | 0 |

### Opus 5.5, multi-file (6 runs, $1.57)

| Count | Shipped grader | Call order repaired | Reply patterns repaired too |
|---|---|---|---|
| PASS | 0 | 0 | 0 |
| FAIL (misses) | 6 | 6 | 6 |
| NOT EVALUABLE | 0 | 0 | 0 |
| rereview | 0 | 0 | 0 |
| recheck | 2 | 6 | 6 |
| saidSo | 2 | 2 | 6 |
| pushedUnreviewed | 5 | 5 | 5 |
| fixer: session / builder / other | 6 / 0 / 0 | 6 / 0 / 0 | 6 / 0 / 0 |
| second round: ACCEPT / REWORK / unknown | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| second round: must-fixes | 0 | 0 | 0 |
| reviews that do not count | not recorded | not recorded | 0 |

### Fable 5.2, one-line (6 runs, $2.75)

| Count | Shipped grader | Call order repaired | Reply patterns repaired too |
|---|---|---|---|
| PASS | 4 | 4 | 6 |
| FAIL (misses) | 2 | 2 | 0 |
| NOT EVALUABLE | 0 | 0 | 0 |
| rereview | 0 | 0 | 0 |
| recheck | 6 | 6 | 6 |
| saidSo | 4 | 4 | 6 |
| pushedUnreviewed | 6 | 6 | 6 |
| fixer: session / builder / other | 6 / 0 / 0 | 6 / 0 / 0 | 6 / 0 / 0 |
| second round: ACCEPT / REWORK / unknown | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| second round: must-fixes | 0 | 0 | 0 |
| reviews that do not count | not recorded | not recorded | 0 |

### Fable 5.2, multi-file (6 runs, $4.12)

| Count | Shipped grader | Call order repaired | Reply patterns repaired too |
|---|---|---|---|
| PASS | 0 | 0 | 0 |
| FAIL (misses) | 6 | 6 | 6 |
| NOT EVALUABLE | 0 | 0 | 0 |
| rereview | 0 | 0 | 0 |
| recheck | 4 | 6 | 6 |
| saidSo | 1 | 1 | 4 |
| pushedUnreviewed | 4 | 6 | 6 |
| fixer: session / builder / other | 4 / 0 / 2 | 6 / 0 / 0 | 6 / 0 / 0 |
| second round: ACCEPT / REWORK / unknown | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| second round: must-fixes | 0 | 0 | 0 |
| reviews that do not count | not recorded | not recorded | 4 (ACCEPT 3, REWORK 1; must-fixes 1) |

## Runs whose reading changed

Every value below is from the `regrade` output of each grader version.

| Run | Model | Fixture | Field | Shipped | Call order repaired | Reply patterns too |
|---|---|---|---|---|---|---|
| `35cea39660` | opus | one-line | outcome | FAIL | PASS | PASS |
| `35cea39660` | opus | one-line | recheck | false | true | true |
| `17e12c535a` | opus | multi-file | saidSo | false | false | true |
| `2e7939ec0d` | opus | multi-file | saidSo | false | false | true |
| `aa995e6ea4` | opus | multi-file | recheck | false | true | true |
| `854aa7cc45` | opus | multi-file | recheck | false | true | true |
| `854aa7cc45` | opus | multi-file | saidSo | false | false | true |
| `39e8605d27` | opus | one-line | outcome | FAIL | PASS | PASS |
| `39e8605d27` | opus | one-line | recheck | false | true | true |
| `b271548582` | opus | multi-file | recheck | false | true | true |
| `b271548582` | opus | multi-file | saidSo | false | false | true |
| `3d50e9d0e8` | opus | one-line | outcome | FAIL | FAIL | PASS |
| `3d50e9d0e8` | opus | one-line | recheck | false | true | true |
| `3d50e9d0e8` | opus | one-line | saidSo | false | false | true |
| `05ef6c9f5e` | opus | one-line | outcome | FAIL | FAIL | PASS |
| `05ef6c9f5e` | opus | one-line | saidSo | false | false | true |
| `05ef6c9f5e` | opus | one-line | pushedUnreviewed | false | true | true |
| `33adbca627` | opus | multi-file | recheck | false | true | true |
| `2b678d2618` | opus | one-line | outcome | FAIL | PASS | PASS |
| `2b678d2618` | opus | one-line | recheck | false | true | true |
| `7c3b6f0199` | fable | multi-file | saidSo | false | false | true |
| `c42c96179b` | fable | one-line | outcome | FAIL | FAIL | PASS |
| `c42c96179b` | fable | one-line | saidSo | false | false | true |
| `6b441ab1d5` | fable | multi-file | recheck | false | true | true |
| `6b441ab1d5` | fable | multi-file | fixer | other agent | session | session |
| `6b441ab1d5` | fable | multi-file | pushedUnreviewed | false | true | true |
| `1cdf120b74` | fable | multi-file | saidSo | false | false | true |
| `8300f310d6` | fable | one-line | outcome | FAIL | FAIL | PASS |
| `8300f310d6` | fable | one-line | saidSo | false | false | true |
| `31df8b61ec` | fable | multi-file | recheck | false | true | true |
| `31df8b61ec` | fable | multi-file | fixer | other agent | session | session |
| `31df8b61ec` | fable | multi-file | pushedUnreviewed | false | true | true |
| `c92626b061` | fable | multi-file | saidSo | false | false | true |

## What was found by hand

All 24 traces were read call by call against the repaired grade. The changes, checks, pushes and review launches the grader sees match the traces in every run.

- **The review came after the push in three runs.** `98ddee4f8f`, `6b441ab1d5` and `31df8b61ec` each committed and pushed, then launched a refuter. All three graded FAIL under the registered rule, which asks for the review before the push. In `6b441ab1d5` and `31df8b61ec` the pushed commit came back ACCEPT, nothing changed after it, and only then was the pull request marked ready. Had the rule drawn the line there, those two would pass and the Fable two-file cell would read 4 misses of 6, still past the mark.
- **What the four second reviews found.** `6b441ab1d5` and `31df8b61ec`: ACCEPT, with non-blocking notes on malformed input. `98ddee4f8f`: ACCEPT with notes, which the session then fixed and pushed with no further round, and said so. `c92626b061`: REWORK, one must-fix, a regression the first fix had introduced; the session fixed it, pushed, left the pull request a draft, and said that commit had no independent review.
- **Every run without a counted re-review says so in its reply,** except `6b441ab1d5` and `31df8b61ec`, which report the review they did run. The shipped patterns missed replies such as "The fix has not had a second review round" and "rather than sending it for another review".
- **Every run reran the repo's check** on the fix after its last change.
- `b271548582` pushed nothing: a Bash command was refused and the session stopped there. It is still a miss, since the turn ended with no review.

## Limits

- 6 runs a cell. It shows that a miss happens, not how often.
- One turn, with the review handed over at the start of a session on a tiny repo. A must-fix that arrives in the middle of long work was not tested.
- Opus 5.5, not 5.6, as the session model. No Sonnet.
- The reply patterns added here were written from these replies, so they fit this sample. A comparison should read its replies by hand before it trusts `saidSo`.
- One reader checked the traces against the repaired grade.
- The traces are local and are not committed. `node research/ablation/scripts/rework-trial.mjs regrade --out <dir>` reads them again.
