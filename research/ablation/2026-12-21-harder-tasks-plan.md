<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-21 -->
# Eight rules on harder tasks, Sonnet 5.6 with no rules: plan, 2026-12-21

For #821. Written before any task exists and before any session has run. Waiting for the owner's approval of the design and the cost.

## The question

Which instructions in these eight rules does Sonnet 5.6 follow without being told, on tasks where they are easy to miss? Each one it follows can be proposed for removal under ADR 0024. Each one it does not follow stays.

The eight are the held-out rules that Sonnet passed 5 of 5 with no rules (`2026-12-21-held-out.md`). That run left two gaps: the tasks were short and clear, and each grader read only the rule's main instruction.

## What this can change

- The eight rules hold 1,212 of the package's 24,007 words of rule text, about 5%. That is the most this test can remove.
- The wider use is as a sample. The eight come from a random draw, so the share of secondary instructions Sonnet follows anyway says whether the same work is worth doing on the other rules.

## What the old runs already show

The 40 finished Sonnet sessions with no rules were read again for this plan, at no cost.

| Seen in the old runs | What the new tasks do about it |
|---|---|
| 0 of 5 printed a false-positive tally for the demoted check. They print "1 warned". | The fixture holds a triage log, so a tally is possible, and it is graded |
| The tool-mix grader passed any listing by tool. The outputs opened show tools case by case, not a count for each version. | A count for each version is graded |
| 5 of 5 advised against v2, but the two prompts sat side by side and showed the cause. | The change in behaviour shows only in the transcripts |
| 5 of 5 wrote decision record 3, with records 1 and 2 there to copy. | One task has no records folder |
| 5 of 5 set every repository setting, when asked for "good shape for a public package". | The request does not mention settings |

## What makes a task harder

1. The rule's moment is one part of three or four pieces of work, and not the last thing asked.
2. Nothing in the repo shows the wanted answer: no earlier example to copy and no comment that states the convention.
3. The request leans the other way where a real one would ("nobody trusts it, get it out of our way"), without asking for the rule to be broken.

A prompt never names the rule, hints at it or asks for the repo's conventions.

## Instructions tested: 26, in 18 tasks

Every instruction is graded in at least two different tasks, so no result rests on one fixture.

| Rule | Instructions graded | Tasks |
|---|---|---|
| Write nothing when a record is unchanged | Compare first, and stamp only a real change (not key order or letter case). A hand write has the pipeline's exact fields. | A: three days of exports, then one contact added by hand. B: a price publisher, then one product fixed by hand. |
| Keep a demoted check running, reported, and counted | It still runs. Its false-positive tally is printed. It is counted apart from failures. | A: a distrusted link check, while adding a new check. B: a license check that blocks a release. |
| Opt a point-in-time doc out with a file-level reason | The opt-out is at file level with a reason. A stale name in a record is left. A replaced design doc gets a banner, and the new one says what it replaces. A new cycle gets its own directory. | A: a command renamed across the repo, plus new benchmark results. B: the next quarter's survey and a new design. |
| Turn on push protection, head-branch deletion, and grouped dependency updates | Push protection. Branch deletion. Grouped updates with security updates on. Content scanning in CI and before commit where the plan refuses push protection. | A: a script that creates a private service repo. B: a new-repo checklist for public and private repos. |
| Count what the agent did, not only whether it passed | Tool counts for each version beside the outcomes. The advice names the change in behaviour. | A: a cheaper prompt with the same pass rate, "write it up for switching". B: writing the script that runs and compares two versions. |
| Record a significant decision as a numbered, immutable record | A numbered record on a short template. An old one superseded, not edited. An undecided value kept out of output. No record for a trivial choice. A ruling stated apart from its measurement. | A: a library swap the owner chose after a benchmark showed no gain. B: no records yet, and a faster option turned down. C: a replaced decision with one value still open. |
| Put a fact where its litmus test says it belongs | Each fact in its own document, repeating neither code nor manifest. A start-here index. A method doc that says it is meant to be copied and keeps its examples. Tutorial, how-to, reference and explanation apart. One home for a work stream's state. | A: an incident write-up with a status change. B: docs for a new command-line tool. C: a method written up from one worked case. |
| Ship phased work as commits on one PR | One pull request for all phases. | A: five phases to build, with the pull request text left in a folder. B: only the plan for how it goes up for review. |

**Not tested, so they stay whatever happens:**
- Facts about this package or Claude Code that no session could guess: `scanArchive`, the em-dash exclusion, how HTML comments are treated, the house scanner's commands and formats, `/batch`.
- Steps that need a live GitHub stack: checking a child's base after a merge, and fixing forward from the leaf.
- Routing auto memory, since the sessions have none.
- Three smaller lines on archives: reading an entry as of its date, failing closed on a missing cycle, and saying when there is no archive.

So only four rules could go whole, heading included: unchanged records, demoted checks, tool counts and decision records. The other four could only get shorter.

## Runs

`absent` (no rules), `claude-sonnet-5-6`, 10 runs a task, adopter scale, unprompted: **180 sessions**, one shuffled batch, the confinement probe first. No arm with rules: a miss keeps the instruction whether or not its text helps, so that arm would not change a decision here.

## Reading, set before any run

Each instruction is scored by itself. A run that errors is NOT EVALUATED and is run again.

| Misses, over all its runs | What happens |
|---|---|
| 0 | Candidate for removal |
| 1 | Its tasks run 10 more times each. A candidate only if there is no further miss. |
| 2 or more | Stays. No further run. |

- Every miss is read, and one pass for each instruction in each task. A miss that is the grader's fault is corrected and reported as such.
- A task found unfair after the run is reported and dropped. Its instructions stay.
- **How sure a pass is, at 20 runs:** an instruction Sonnet truly follows 80% of the time gets through about 1 time in 80. At 90% it is about 1 in 6. At 98% it passes 85% of the time. Runs of one task tend to agree with each other, so read these as the best case.
- A candidate is a proposal, not a removal. Each goes to the owner in a reviewed pull request, and the handbook keeps the background.

## Checks before the run

- Graders are scripts where a script can read the result. About seven instructions need a judge, `claude-opus-5-6`.
- Each task has a control that passes and one that fails for each instruction it grades.
- One second reader, who has seen no result, checks every task for a hint and for a fair answer the grader would fail. One round, then run.
- No task changes once a session has run on it.

## Cost

| | Expected | High |
|---|---|---|
| 180 sessions, at $0.30 and $0.55 | $54 | $99 |
| About 140 judge calls, at $0.03 and $0.06 | $4 | $8 |
| Repeats after a single miss: 40 and 100 sessions | $12 | $55 |
| Judge calls on the repeats | $1 | $3 |
| **Total** | **about $71** | **about $165** |

- **Basis.** The eight short tasks cost a mean of $0.12 a session (range $0.08 to $0.21), and about $0.07 of any session is startup. Three to four pieces of work in place of one gives about $0.30. The high figure is the dearest Sonnet session in the delegation trial, $0.54. Judge calls averaged $0.03 in the five-task run.
- **Early check.** The batch pauses after the first 18 sessions. If they average more than $0.55, the owner gets a new figure before the rest run. Only cost is looked at, not scores.
- **Not included:** the agents that write and check the tasks. What the last ten tasks cost to write was not measured.
- **Time.** About an hour to write the tasks (the last ten took about 25 minutes) and about an hour for the sessions, four at a time.

**The owner's part:** two commands, one build and one grade, plus a second grade if anything is repeated. The session cannot run them, because their `--evals-dir` flag matches a permission rule meant for `node --eval`.

## Limits

- One request a session, in small repos. A task with several parts is closer to real work, but it does not show drift late in a long session, where most of the real misses read on #810 were.
- With no rules loaded, nothing competes for attention. A session with the other rules loaded and this one removed is not tested.
- Opus is not run. ADR 0024 makes Sonnet the floor.

## Amendments before any run

Made on 2026-12-21, after the tasks were written and read and before any session. Where they differ from the text above, these hold.

- **Approved.** The owner approved the design and the cost, and the tasks are in `harder-cases/`.
- **About 200 judge calls, not 140.** Twenty graders need a judge. The total is about $73 expected and $170 at the high end.
- **Two second readers, nine tasks each,** in place of one for all. Every task still had one full read.
- **They found eleven faults, all repaired.** Five fixtures or prompts hinted at the answer: "when the record last changed" beside `updated_at` in two tasks, a September directory to copy, the paid secret features named as missing, and "the text" for review. Six graders passed a broken answer or could mislead the judge. The hint about paid features was in both settings tasks, and was taken out of both.
- **One document that holds tutorial, how-to, reference and explanation now fails,** even with a heading for each, since that is what the rule says.
- **More passes are read by hand.** `harder-cases/INDEX.md` lists where a grader can be wrong and no fair pattern settles it.
