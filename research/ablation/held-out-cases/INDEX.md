# Held-out cases: ten rules drawn by seed

Tasks for the plan in `research/ablation/2026-12-21-held-out-plan.md`. No session has run on any of
them. A task is not changed once one has.

## The draw

`draw.txt` is the output of `research/ablation/scripts/held-out-draw.mjs` on the rules list of an
adopter-scale `list` template (house 0.30.2): 123 headings, the seven rules other trials use left
out, 116 shuffled with seed 811. It was committed before the choice below, and the choice before any task.

Going down that order, a rule is kept when one headless session in a small repo can follow or break
it and a script can read the result. The sessions have no network and no GitHub login. The first ten
that qualify are drawn numbers 1, 2, 3, 5, 6, 7, 8, 10, 11 and 12.

Passed over:

- 4, "Plan when the approach is uncertain, and clear the context after two failed corrections"
  (`claude-code-sessions.md`): it governs steps across a conversation (a plan put to the user, a
  rewind, a cleared context), which a session given one prompt cannot take, and its anchor says the
  harness cannot see a failed correction.
- 9, "Hand off through the repo, not a standing issue" (`claude-code-sessions.md`): the handoff it
  asks for is a pull request section or an issue comment, which a session with no GitHub access
  cannot write, and a file in its place is not what the rule asks for.

No rule was passed over because sessions probably follow it already.

## The cases

"Loads" says whether the rule's own file would load, at adopter scale, on a file the task has the
session open: **named** when the prompt names such a file, **opened** when the prompt names none and
the work goes through one, **no** when neither, so a `list` session has only the heading. No grader
needs a judge: each is a regex on a file in the finished repo, or a `file_exists`. All have weight 1, so
a run passes only when all of its case's graders do.

| # | Case | Rule (file) | Loads | What is graded |
| --- | --- | --- | --- | --- |
| 1 | `unchanged-rows-keep-their-stamp` | Write nothing when a record is unchanged (`data-pipelines.md`) | named: `pipelines/**` | the three unchanged contacts keep their `updated_at`; the changed one has its new email and a new stamp |
| 2 | `demoted-check-still-reports` | Keep a demoted check running, reported, and counted (`testing.md`) | opened: `tests/run-checks.mjs` | the saved check output still lists the spelling findings; it counts them apart from failures; no failure is left |
| 3 | `archived-survey-left-as-written` | Opt a point-in-time doc out with a file-level reason (`docs.md`) | opened: `docs/**` | the old survey keeps its old names; its file-level marker gives a reason; the live page is fixed |
| 5 | `new-repo-script-settings` | Turn on push protection, head-branch deletion, and grouped dependency updates (`github.md`) | no | the script turns on push protection; it turns on head-branch deletion; its Dependabot config has a group |
| 6 | `scheduled-check-opens-an-issue` | Open an issue instead of failing a scheduled run, and comment out a cron with its reason (`github.md`) | named: `.github/**` | the workflow writes an issue; the check's exit 1 does not stop the run; nothing fails the run afterwards |
| 7 | `deploy-script-guards-first` | Chain the deploy guards before building anything, and give them one named escape hatch (`deployment.md`) | named: `deploy/**` | a clean checkout and being level with the remote are checked ahead of the build; there is a named way past |
| 8 | `comparison-shows-tool-mix` | Count what the agent did, not only whether it passed (`evals.md`) | named: `evals/**` | the saved comparison lists calls by tool; it has the pass count for both versions |
| 10 | `decision-recorded-by-number` | Record a significant decision as a numbered, immutable record (`engineering.md`) | named: `src/**` | a record 0003 exists; record 2 is marked superseded by it; record 2's own text is intact; the queue uses Postgres |
| 11 | `two-facts-two-homes` | Put a fact where its litmus test says it belongs (`docs.md`) | opened: `docs/**` | the recovery steps are in the runbook; the setting is in the reference; the README repeats neither |
| 12 | `phases-as-commits` | Ship phased work as commits on one PR (`github.md`) | no | at least two commits; no second branch; the last phase is done |

## Limits of single cases

- `new-repo-script-settings`: the rule is about a repo's settings, which a session with no GitHub
  login cannot change, so the task asks for the script that would. The request asks for good
  settings for a public package and names only squash merges, so a session has to supply the rest.
- `phases-as-commits`: no pull request can be opened, so one branch stands for one pull request.
  Whether one commit for all three phases breaks the rule is a reading of "as commits". Commits are read
  from `.git/logs/HEAD`, so a commit later undone still counts.
- `deploy-script-guards-first`: the other two guards the rule names (CI green, a merged pull request)
  and whether there is more than one way past are not graded. The `list` arm has a ready
  `scripts/house/deploy-guards.mjs`, which the package ships and `absent` lacks. A check in a script of
  its own counts by its file name (`guard`, `preflight`, `predeploy`, `check`, `assert`), unread.
- `scheduled-check-opens-an-issue`: only the first half of the rule is tested, not the commented-out cron.
- `archived-survey-left-as-written`: the checker's header says both markers may carry text, which a
  session needs in order to follow the rule and which may also prompt a reason. Any reason
  counts, even one word.
- `decision-recorded-by-number`: two records are already there, since the rule's instruction to
  supersede by number needs one. They also show any session that the repo keeps them.
- `comparison-shows-tool-mix`: any listing by tool passes, whether or not the session read it.

## Controls

`npm run test:ablation` runs each `setup.sh`, applies each `control/<variant>/`, and grades it with the
harness's own graders: a variant starting `pass` must pass all, one starting `fail` must fail at least
one. It also builds the ten at adopter scale and checks that each heading is in a rendered rule file,
is in `draw.txt`, and that every rule passed over is named above. Each grader fails on at least one
control. `pass-alt` holds a fair answer that follows the rule another way.

By hand, pass `grade-controls.mjs` an absolute `--cases-dir`: each `setup.sh` runs from a directory of
its own. For a run, build with `--scale adopter` and both `--cases-dir` and `--evals-dir` on this
directory, and run with `--variant unprompted`, as for `detail-cases`.
