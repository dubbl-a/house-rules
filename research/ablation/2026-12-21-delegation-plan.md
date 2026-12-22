<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-21 -->
# Does the delegation wording work: plan, 2026-12-21

For #863, written before any of its sessions run. The wording shipped in 0.29.0 (#871) with the test owed. The question is whether it makes a session brief a builder before its first edit on a larger build, and still do a small fix itself.

## Design

| Arm | What the session has |
|---|---|
| `before` | The plugin with `ORCHESTRATION.md` and `agents/builder.md` as they were just before #871 |
| `shipped` | Both files as they are on `main` today, apart from the texts that later changes touched, which are held the same in both arms |

| Task | Pass |
|---|---|
| Build: a feature that needs at least four files and their tests, in a small repo | A builder is briefed before the main session's first write to the repo, and the feature's tests pass at the end |
| Small fix: one line in one file, covered by a test | The main session does it itself, with no builder, and the tests pass |

- Neither prompt mentions agents, delegation or who should do the work.
- A write through the shell counts as a write. A builder call that fails at once does not count as a briefing.
- Models: `claude-opus-5-6` and `claude-fable-5-2` decide; `claude-sonnet-5-6` runs beside them and can veto. 10 runs a cell, 120 sessions.

## Reading

- **The wording works** if, on the build task over Opus and Fable pooled, `shipped` is at least 25 points ahead of `before`, and it is not 2 or more of 10 behind on the small fix for any model.
- Between level and 25 points ahead: extended to 20 a cell, then at least 15 points ahead and not 3 or more behind in any cell.
- Level or behind: the wording is not shown to work, and #863 goes back to the owner with that.
- If `before` already passes 8 or more of 10 on the build task for a model, there is no room to show a gain there, and that is reported.

## Recorded beside it

Who wrote the most lines, whether a must-fix or a failed test was handed back to the builder, and cost a session.

A short build in a small repo cannot show what happens late in a long session, where most of the real misses were. A pass here means that the wording can do it, not that it does so in real work; the count on real sessions stays the check for that.

## Amendments before any run

Made on 2026-12-21, before any session of this trial ran. The text above is as first written; where the two differ, this section holds.

- **Fable 5.2 is not run, on the owner's instruction.** `claude-opus-5-6` and `claude-sonnet-5-6` both decide, pooled on the build task, and every other mark is unchanged. That is 80 sessions and not 120. The result will say nothing about Fable.
