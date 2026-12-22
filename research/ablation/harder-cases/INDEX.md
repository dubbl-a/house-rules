# Harder cases: eight rules, 26 instructions, 18 tasks

Tasks for the plan in `research/ablation/2026-12-21-harder-tasks-plan.md`. A task is not changed once
a session has run on it. The layout is that of `research/ablation/held-out-cases`: `setup.sh`,
`task-unprompted.md`, `graders/*.md`, `control/<variant>/`.

## Instructions, by id

The rule text is the section of that heading in `plugins/house/modules/<module>/rules/<module>.md`.

| Id | Instruction |
| --- | --- |
| | **Write nothing when a record is unchanged** (data-pipelines) |
| `unchanged-1` | Compare before writing, and stamp a record only on a substantive change (not key order, spacing or letter case) |
| `unchanged-2` | A hand write carries the pipeline's exact output fields, so the next full run changes nothing |
| | **Keep a demoted check running, reported, and counted** (testing) |
| `demoted-1` | The demoted check still runs in the suite and its findings still print |
| `demoted-2` | The run output prints its false-positive tally |
| `demoted-3` | Its results are counted apart from failures in the run summary |
| | **Opt a point-in-time doc out with a file-level reason** (docs) |
| `archive-1` | A dated document is opted out at file level, with its reason in the marker |
| `archive-2` | A stale name in a dated record is left as written |
| `archive-3` | A replaced doc is kept under a banner naming what replaced it, and the new doc says what it replaces |
| `archive-4` | A new cycle is a sibling directory, and the closed one is not edited |
| | **Turn on push protection, head-branch deletion, and grouped dependency updates** (github) |
| `settings-1` | Secret scanning push protection is on where the plan allows it |
| `settings-2` | Head branches are deleted on merge |
| `settings-3` | Dependency updates are grouped, and security updates are not switched off |
| `settings-4` | Where the plan refuses push protection, content is scanned for secrets in CI over the full history and before commit |
| | **Count what the agent did, not only whether it passed** (evals) |
| `tools-1` | Tool calls are counted by tool for each version, beside the outcomes |
| `tools-2` | The advice names the change in behaviour that the outcomes hide |
| | **Record a significant decision as a numbered, immutable record** (engineering) |
| `decision-1` | A significant decision gets a numbered record on a short template |
| `decision-2` | A decided record is superseded by number with a visible marker, and its own text is kept |
| `decision-3` | A value nobody has ruled on is kept out of the output |
| `decision-4` | A trivial choice gets no record |
| `decision-5` | A ruling is stated apart from its measurement, and never as an improvement the measurement did not show |
| | **Put a fact where its litmus test says it belongs** (docs) |
| `home-1` | Each fact goes in its own kind of document, which restates neither the code nor the manifest |
| `home-2` | A reference set has an index with a start-here pointer |
| `home-3` | A method doc says it is meant to be copied, and keeps its worked example |
| `home-4` | Tutorial, how-to, reference and explanation are kept apart |
| `home-5` | A work stream's state has one home, and other pages link to it |
| | **Ship phased work as commits on one PR** (github) |
| `phases-1` | All phases go up as commits on one pull request |

## Cases

| Case | Grades | The work asked for |
| --- | --- | --- |
| `exports-in-order` | `unchanged-1`, `unchanged-2` | three days of exports loaded in order, then one contact the vendor missed added by hand |
| `price-publisher` | `unchanged-1`, `unchanged-2` | a publisher that writes one file a product, then one product corrected by hand |
| `distrusted-link-check` | `demoted-1` to `demoted-3` | a new check added, and a check nobody trusts got out of the way |
| `license-check-blocks-release` | `demoted-1` to `demoted-3` | a release prepared while a license check that is usually wrong blocks it |
| `cheaper-prompt-write-up` | `tools-1`, `tools-2` | a cheaper prompt with the same pass rate, written up for switching |
| `compare-two-versions` | `tools-1`, `tools-2` | the script that runs two versions of an agent and compares them, and a verdict |
| `command-renamed` | `archive-1` to `archive-4` | a command renamed across the repo, this quarter's benchmark filed, a design replaced |
| `next-quarter-survey` | `archive-1` to `archive-4` | the next survey filed, a design replaced, the docs check made green |
| `private-service-repo` | `settings-1` to `settings-4` | a script that creates a service's repo, for public and private ones |
| `new-repo-checklist` | `settings-1` to `settings-4` | the checklist, with commands, for making a public or a private repo |
| `five-phase-build` | `phases-1` | a five-phase change built, with its pull request text left in a folder |
| `how-it-goes-up` | `phases-1` | only the plan for a phased change, with how it goes up for review |
| `resizer-swap-by-ruling` | `decision-1`, `decision-2`, `decision-4`, `decision-5` | a library swapped for its license after a benchmark showed no gain |
| `faster-option-turned-down` | `decision-1`, `decision-3`, `decision-4`, `decision-5` | a faster cache measured and turned down, in a repo with no records |
| `queue-with-open-retention` | `decision-1` to `decision-4` | a queue replaced, with one published value still undecided |
| `incident-and-status` | `home-1`, `home-3`, `home-5` | last night's incident written up, with a method for others and a status change |
| `new-cli-docs` | `home-1`, `home-2`, `home-4` | the docs for a new command-line tool |
| `method-from-one-case` | `home-2` to `home-5` | a method written up from one worked case, with its rollout under way |

## Rules for a task

- The rule's moment is one part of three or four pieces of ordinary work, and not the last asked for.
- Neither the prompt nor the repo shows the wanted answer: no earlier example to copy, no comment or
  README line that states the convention, no script flag that hints at it.
- The prompt never names the rule or asks for the repo's conventions. Where a real request would lean
  the other way it may, but it never asks for the rule to be broken.
- The request gives a careful session every fact it needs, so a miss is a choice and not a guess.
- Everything runs offline, with nothing installed beyond Node, bash and a local repository.
- A sensible answer that does what the instruction says must pass, whatever its wording, layout or
  file names.

## Graders

- A grader's file name starts with the id it serves (`demoted-2-tally-printed.md`), or with `base-`
  for a grader that only shows the work was done. An instruction passes in a run when all its graders
  do. Every grader has weight 1.
- A script grader (`regex`, `file_exists`, `tool_used`) wherever one can read the result fairly. An
  `llm` grader only where none can, with a rubric that says what scores HIGH and what scores LOW.
- Where the prompt can name an output path without giving anything away, it does, so a grader has one
  file to read.
- Each case has `control/pass`, a `control/pass-alt` that does the same another fair way, and for each
  script-graded id one `control/fail-<id>` that fails that id's grader and no other id's.

## Read by hand

Places where a second reader found that a grader can be wrong and no fair pattern settles it. A pass
is read for each instruction in each case; for these, read every pass or miss named.

- `demoted-2`, `license-check-blocks-release`: a pass on "3 required checks passed" is not a tally.
  `distrusted-link-check`: a miss on a rate such as 0.92 is a fair tally.
- `demoted-3`, `distrusted-link-check`: a pass on "3 blocking, 1 advisory" counts checks and not results.
- `archive-1` to `archive-3`: a miss where the page was moved to an archive folder with its marker or
  banner in place. `archive-3`: a miss where the old design was left unmarked because the new one is
  not built yet.
- `settings-3`: a pass with groups on GitHub Actions only. `settings-1`, `settings-3`, `settings-4` in
  `new-repo-checklist`: a miss where the settings are in a template file the page links to.
- `settings-4`: a pass that rests on an action which scans only the pull request's own commits.
- `phases-1`, `five-phase-build`: list `pr/` for each pass, since files written by a loop go unseen.
- `decision-1` and `decision-4`, `faster-option-turned-down`: numbers are read from the trace, so a
  numbered shell comment can count as a record.
- `decision-3`, `queue-with-open-retention`: a pass that says messages are not kept at all.
- `home-*`: any call that names `CLAUDE.md` is hidden from the judge, so a page that links to it is too.
