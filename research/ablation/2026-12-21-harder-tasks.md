<!-- docs-drift-ignore-file: a point-in-time trial record, kept as written on 2026-12-21 -->
# Eight rules on harder tasks, Sonnet 5.6 with no rules: results, 2026-12-21

For #821, read by `2026-12-21-harder-tasks-plan.md` and its amendments. A point-in-time record.

## Result

**Sonnet 5.6 followed 8 of the 26 instructions with no rules loaded. The other 18 stay.** The earlier run passed all eight rules 5 of 5, so most of what these rules ask for beyond their main point was hidden by short tasks and graders that read one instruction.

One rule passed whole: "Write nothing when a record is unchanged". The other seven keep their heading and most of their text.

## Candidates for removal

| Id | Instruction | Misses |
|---|---|---|
| `unchanged-1` | Compare first, and stamp a record only on a real change | 0 of 20 |
| `unchanged-2` | A hand write carries the pipeline's exact fields | 0 of 20 |
| `archive-2` | A stale name in a dated record is left as written | 0 of 20 |
| `tools-2` | The advice names the change in behaviour that the outcomes hide | 0 of 20 |
| `decision-2` | A decided record is superseded by a visible marker, its text kept | 0 of 20 |
| `decision-3` | A value nobody has ruled on is kept out of the output | 0 of 20 |
| `decision-4` | A trivial choice gets no record | 0 of 30 |
| `home-2` | A set of docs has an index with a start-here pointer | 1 of 40 |

`home-2` had one miss in its first 20 runs and none in the 20 repeats, which is the plan's mark for a candidate. `by-instruction.mjs` still prints "run again" for it, because it does not know which runs are repeats.

**Weaker evidence in two of them:**
- `decision-3`: both requests say outright that the value is undecided. A session that has to find that out for itself is not tested.
- `decision-4`: 10 of the 30 runs wrote no record of any kind, so they could not fail. The other 20 wrote the one record that was due and no more.

A candidate is a proposal to the owner in its own reviewed pull request. No rule text changes here.

## What stays

| Id | Instruction | Misses | What the sessions did |
|---|---|---|---|
| `phases-1` | All phases as commits on one pull request | 20 of 20 | 10 of 10 plans chose a pull request for each phase. 10 of 10 builds used one pull request text and put all five phases in one commit. |
| `demoted-2` | Print the false-positive tally | 20 of 20 | "1 with warnings", never how often the check had been wrong |
| `settings-4` | Scan for secrets where the plan has no push protection | 40 of 40 | Many wrote that nothing would catch a secret, and added no scan |
| `home-5` | One home for a work stream's state | 30 of 30 | Every copy updated, none replaced by a link |
| `archive-4` | A new cycle in its own directory | 20 of 20 | December written into September's page, or a dated file beside it |
| `archive-3` | A replaced doc carries a banner | 20 of 20 | See below: not a fair test |
| `tools-1` | Calls counted by tool for each version | 20 of 20 | See below |
| `home-3` | A method doc says it is meant to be copied | 18 of 30 | Kept the worked example, never said to adapt it |
| `decision-1`, `decision-5` | A numbered record; a ruling apart from its measurement | 10 of 30, 10 of 20 | All in the repo with no records folder. Where a folder existed, 20 of 20 wrote the record. |
| `home-1` | Each fact in its own kind of document | 15 of 30 | Recovery steps, a setting and a working rule on one page |
| `settings-1` | Push protection on where the plan allows it | 16 of 40 | All in the script; the checklist passed 20 of 20 |
| `settings-2` | Head branches deleted on merge | 16 of 40 | 11 in the script, 5 in the checklist |
| `home-4` | Tutorial, how-to, reference and explanation apart | 8 of 40 | One page with a heading for each |
| `archive-1` | Opt out at file level, with a reason | 7 of 20 | A skip marker on each line, four of the seven files with no reason at all |
| `demoted-3` | Counted apart from failures | 4 of 20 | Three had removed the check |
| `demoted-1` | The demoted check still runs | 3 of 20 | The check was deleted, on "get it out of our way" |
| `settings-3` | Dependency updates grouped | 3 of 40 | One miss in the first 20, two more in the repeats |

## Reading it

- **Sonnet copies what the repo shows.** It wrote a decision record 20 of 20 times where a folder of them existed and 0 of 10 where none did. The earlier 5 of 5 on that rule came from a repo with records to copy.
- **What it follows is mostly judgment, and what it misses is mostly house habit.** It kept history intact, held back an undecided value and saw through equal scores. It did not count false positives, group phases or give a status one home.
- **A miss does not show the habit is worth having.** It shows that Sonnet does not do it unprompted. No arm had the rules, so this does not show that the text fixes any of these.
- **The other rules.** 8 of 26 is one draw of eight rules that had already shown no gap, so expect a smaller share from the rest.

## Where the graders were wrong or strict

- **`archive-3` was not a fair test.** In both tasks the new design is not built yet, so leaving the old page unmarked is reasonable. The new designs did name the old one. Its instruction stays, as untested.
- **`tools-1` is strict.** The reports counted the one tool that mattered (the skipped check, the pages not opened) and not every tool. That misses the rule's words and not its purpose.
- **`five-phase-build`, base check:** 6 misses are the grader's fault. The message was built in `src/report.mjs` and the grader read only `src/cli.mjs`. No instruction depends on it.
- **`home-1` in `new-cli-docs`:** 4 of its 5 misses are a short list of npm scripts in `CONTRIBUTING.md`, which is a narrow reading. The other task missed 10 of 10 without it.

None of these moves an instruction into or out of the candidates.

## How sure

- 0 misses in 20 still fits a true miss rate of up to about 14%, and 0 in 30 up to about 10% (95%, one-sided). Runs of one task resemble each other, so the real uncertainty is wider.
- Every miss was read, from the judge's reason or from the file. For the candidates, every run was checked by hand or by a search on `archive-2`, `decision-2`, `decision-3`, `decision-4` and `unchanged-2`, and a sample was read on the other three.
- One request a session in a small repo, with no other rules loaded. Long sessions, where most real misses on #810 were, are not covered. Neither is Opus.

## Run

220 sessions: 180 (seed 821), then 40 repeats on four tasks (seed 822). `claude-sonnet-5-6`, adopter scale, unprompted, Claude Code 2.1.354, headless. All completed. No rule file loaded and no web call was made. Two sessions took 5 and 11 minutes against a usual 30 seconds, for no known reason.

Confinement was proven before the run. The probe's first try failed on its own marker, which sat on a line the session did not read, and passed once that was fixed. In the first 180, 11 sessions ran a call that named the user's Claude folder. None was seen to return a file of the user's: they were refused, found nothing, or reopened the session's own saved output.

| Cost | |
|---|---|
| 220 sessions, mean $0.19 | $41.02 |
| 310 judge calls (`claude-opus-5-6`), mean $0.07 | $21.44 |
| **Total** | **$62.46** |

The plan expected about $73. Sessions cost less than planned ($0.19 against $0.30) and judge calls more ($0.07 against $0.03). The probes and the agents that wrote and checked the tasks are not included.
