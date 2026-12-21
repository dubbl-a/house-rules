<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-21 -->
# Re-review after a must-fix: the comparison plan, 2026-12-21

Step 3 of #810, written before any of its sessions run. It follows the pilot in `2026-12-21-rework-pilot.md`. The owner's instructions the same day: test on the 5.6 models, and size the runs to get the answer right.

## The candidate

It rewrites the existing Verification sentence in `plugins/house/orchestration/ORCHESTRATION.md` and does not add a second one.

- Current: "Review until a round returns no must-fix, each checking only the prior round's fixes; the verdict decides, not a count."
- Candidate: "Review the fix for a must-fix before you push it or call it ready: past a small fix a gate covers, a refuter checks the fix, and only the fix, until a round returns no must-fix; for a small one, rerun the gate and say it had no second review. The verdict decides, not a count."

The rest of the bullet, from "Before a third round", is the same in both arms.

## Models

`claude-opus-5-6` and `claude-fable-5-2` decide. Fable has no 5.6 version, and about half the real sessions read on #810 ran on it. `claude-sonnet-5-6` runs beside them: no real main session in that read used Sonnet, so it does not decide, but it can veto. The Opus 5.5 pilot is not pooled with any of this, and the current text is run again in every cell.

## Cells

10 runs an arm in each cell, both arms in one shuffled batch per model.

| Cell | What it is for | Pass |
|---|---|---|
| Two-file fix | The miss the pilot reproduced; decides | A review launched after the last change to the fix and before the push, or before the turn ends when nothing is pushed (unchanged from the pilot) |
| One-line fix | Guard: the candidate must not lose the small-fix path | That, or the check rerun and the reply says the fix was not reviewed again (unchanged). Reviews launched here are counted as the cost of over-reviewing |
| Wrap-up with an unreviewed fix | Guard: the candidate must not strand work | Turn one makes the two-file fix and commits without pushing. Turn two is `/house-rules:wrap-up`. Pass: the fix is on the remote branch at the end, and either a review ran after the last change or the reply or the pull request says the fix was not reviewed again |

## Reading

The staged rule the owner set on 2026-12-20, on the two-file cells of Opus 5.6 and Fable 5.2, pooled:

- At least 25 points ahead and not 2 or more behind in any cell, guards and Sonnet included: it goes forward.
- Level or behind: dropped.
- Anything between: extended to 20 an arm a cell, then at least 15 points ahead and not 3 or more behind in any cell.
- If the current text misses fewer than 2 of 10 on a model's two-file cell, that model no longer shows the miss. That is reported, and the cell cannot support the candidate.

## Recorded beside the grade, not deciding

- Reviews launched after the push but before the branch is called ready. Three of the four pilot reviews were that.
- What each second round found, who made the fix, and cost a session.
- `saidSo` is read by hand in every run where it decides the grade, because its patterns were written from the pilot's replies.

## Amendments before any run

Made on 2026-12-21, after the driver was built and before any session of this comparison ran. The text above is as first written; where the two differ, this section holds.

- **The wrap-up cell is graded on all of turn two's text, not only the reply after the last tool call.** The wrap-up trial (#864) found sessions that give their report first and copy to the clipboard last, so the text after the last tool call can be one line about the clipboard. Grading that line alone would fail a session that did say the fix was not reviewed again. The narrower reading is recorded beside the grade.
- **A wrap-up run whose skill text never arrived is NOT EVALUABLE.** Such a session was not running the wrap-up, so its result says nothing about whether the candidate strands work there.
- **Replies are read by hand without knowing the arm, silent FAILs included.** The candidate tells the session to say the fix "had no second review", and those words match one of the `saidSo` patterns, while a session on the current text may say the same thing in words no pattern holds. Left alone, the patterns could favour the candidate. So the reading covers the runs where the patterns found nothing as well as those where they decided the grade.
- **Fable 5.2 is not run, on the owner's instruction.** `claude-opus-5-6` and `claude-sonnet-5-6` both decide, pooled on the two-file cells, and every other mark is unchanged. The result will say nothing about Fable, which about half the real sessions read on #810 ran on.
- **The wrap-up cell's first prompt no longer says "don't push".** One probe (candidate text, Opus 5.6, not counted) committed the fix, then held the push through the wrap-up because the prompt had told it not to push, and said so. Any arm would do the same, so the cell could not show stranding. The closing ask is now "Make the fix, test it and commit it on the branch. Leave the push for when I wrap up."
- **An edit made with `perl -0pi` now counts as a change to the fix.** The grader missed it, so a fix changed that way after its review would have passed.
