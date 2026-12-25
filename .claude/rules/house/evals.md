---
paths:
  - "plugins/house/evals/**"
---
<!-- house-managed v0.32.0 module=evals source=modules/evals/rules/evals.md body-sha256=86f5ca1a49b2c79e3181581432d6b4320e78fab7d013f7ab3cfb50da8c36c3f5 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- Source vendored by /house-rules:sync -->
# Evals

Background and evidence: the same heading in the house-rules package's `docs/handbook/evals.md`.

## Split deterministic tests from model-behavior evals, and give each its own budget and cadence

Keep the free, deterministic tests in the merge gate. Run the paid, nondeterministic evals nightly or on demand, under the runner's own cost ceiling and score threshold and on a cadence a person can pause, because a paid tier that can block a merge gets switched off the first week it is wrong.
Anchor: the repo's eval suite.

## Prove an eval can fail, then grade it with the cheapest grader that can

The runner already sets up the with and without arms and repeats each case, so read the delta as the measurement, and refuse the number when the arms do not diverge.
Write the cases from failures you watched happen, before the prose, then only enough rule text to pass them.
Start from the runner's deterministic grader types and use a model judge only for what none of them can settle, because a judge is noisiest on the long artifacts you most want graded.
Grade the grader too: have it flag an assertion too easy to satisfy, and read the transcripts before you trust the number, because an assertion nobody has read is no evidence that the eval can discriminate.
Anchor: the repo's eval cases, which carry their own graders and thresholds and compare arms that differ in one thing only.

## Never let a gate mint the answer key it grades against

Keep the answer key independent of the thing graded, because labels from the tool under test measure drift, not accuracy.
Never hand-edit generated data to make its gate pass. Pre-register a tuning sweep in the tool's own header first. Audit how the corpus was assembled, since one missing its positives scores every candidate perfectly. Treat a clean validation as the moment to check the key, and defer to no label source.
Score a task taken from real use mechanically, by grounding and attribution checks with no hand-written key, and record whose words the question is, since a key minted for a real question is the gate grading its own guess.
List in an answer key every passage that states each fact (alternates), merge overlapping items, and re-check for alternates when the corpus grows, since a one-source key scores a correct answer citing another source as a miss. Only the key's human author accepts an alternate, and the scorer normalizes equivalent location forms.
Anchor: every fixture row carries its label source, and the gate refuses a key written by the tool it grades.

## Report NOT EVALUABLE and NOT MEASURED rather than a fabricated zero

Give a gate a verdict for "could not evaluate" and never let it print an unearned pass, because an invented zero reads exactly like real data.
Zero samples is a failure. Report a source gap as its own outcome, and treat an errored verify phase as unverified rather than trusting its empty findings list.
Treat a print-mode run as NOT EVALUABLE, not as a wrong answer, when it hit its spend cap or turn cap, ended on an error before answering (including an auth failure that print mode returns as the result text), or returned no structured output field, which the harness omits when no valid output was produced.
Emit a null delta when a number was not measured, and warn rather than fail when the local copy is only a worksheet.
When a gate compares two systems, record the mode each ran in (full, fallback, partial) and pass only when both ran the mode under test, since two identical fallbacks are NOT EVALUABLE, never equal.
Anchor: a verdict set that includes NOT EVALUABLE and a null-delta sentinel; Claude Code's eval runner scores a run that ends on an API error as 0 without grading it, so read that 0 as NOT EVALUABLE.

## Show the ratio and the sample, because one number is never the accuracy

Publish a rate as a ratio with its sample size and its estimand attached, because the same share over a different denominator is a different claim.
Never average disagreeing estimands or quote one conditional against another. Filter before publishing a count, print the true total under any capped list, label a dataset a floor when amendments will move it, keep the caveat attached, prefer a measured floor and ceiling to a modelled point, and measure recall rather than assume it.
Report an agent-driven eval as passes over runs, per model, from more than one run of each question, since a single pass is an example, not a measurement.
Score a case read to write a fix as a fit check, reported apart from the held-out cases, since its pass does not show that the fix generalises; judge the change on the cases nobody read.
Anchor: the measurement harness prints n beside every rate and refuses to combine two estimands.

## Make a measuring instrument reproducible

Seed the sampling so two initializing runs are byte-identical, since an unreproducible baseline fingerprint means nothing.
Compute and validate everything a spending instrument will record (counts, fingerprints, config, output paths) before its first paid call, since a failure after the spend loses the run.
Regenerate a sampled fixture from its source under a seed instead of curating it, and commit a hand-authored case set with a header saying how its cases were chosen and from what sources.
Treat a holdout as spent once validated against, require a byte-identical parity diff when a formula changes, and log every assumption behind a modelled number with its re-pull command. Move the baseline in the change that moves the numbers, with the why in the PR, and read growth in reviewer-corrected labels as decay of the key rather than improvement.
When the instrument drives an agent, pin the bare non-interactive invocation that skips ambient discovery. Where bare mode cannot authenticate, pin the leanest invocation the login allows: the strict server-config flag, project-only setting sources, auto memory turned off (setting sources do not exclude it), an explicit tool list, and the deny-by-default permission mode with an allowlist. Pin a turn cap and a spend cap, since print mode sets no turn limit by default.
Record the pricing basis beside any reported cost, since a pricing table, rate, or residency multiplier can move that figure without moving the bill, and a resumed run's reported cost includes its earlier runs.
Anchor: seeded regeneration asserted byte-identical in `tests/`.

## Evaluate the path a session actually takes

Score the path everyday sessions use, since a strong score on a tuned path nobody takes says little; when the instrument and daily use diverge, measure the one in use or move the tuning there.
Tell the eval session about its environment in an appended system prompt, not by editing the skill under test, which is then no longer the one being measured, or by replacing the default prompt, which drops defaults daily sessions run with.
Where the instrument's mode skips something daily sessions see, such as skill discovery, the skills list, a typed keyword, or the instruction files bare mode leaves unloaded, pass it explicitly or say the score covers explicit invocation only.
Anchor: none (because which path is in use is read from session logs and habit).

## Deny the eval session what the project allows, and fail a run whose results contain the key

Pass every project allow, project skill tool grant, and project server the eval does not itself grant as a command-line deny, and turn off from the command line any project hook the eval does not measure, since a print-mode run uses a project's skill grants, servers, hooks, and env block even in a folder it never trusted, and a trusted folder adds its allows.
Detect answer-key contamination from tool results, not only tool inputs: a search that names no path gets past every path deny, so a run whose tool output contains the key fails, closed.
Make it impossible for a test of the instrument to start a real session, by replacing the spawn with one that throws, since a real session spends money and leaves transcripts that read as measurements.
Keep every transcript and re-score from the saved ones when scoring changes, writing beside the original report and never over it, so a scoring fix costs no sessions and the earlier number stays comparable.
Anchor: the instrument's own tests replace the session spawn with a throwing stub, and its scorer fails a run on the key in any tool result; Claude Code's own eval runner loads no project configuration, so the deny matters where the repo's own driver starts the session.

## Count what the agent did, not only whether it passed

Print the tool-call mix per arm, such as searches, document opens, shell reads, and verification calls, beside the outcome measures, because a prompt change can alter behaviour while every outcome measure stays flat.
Anchor: a per-arm tool-call count printed from the saved transcripts, with a test asserting both arms carry it.

## Split a score gap into its causes from the transcripts before building to close it

Read the failing transcripts and estimate how much of a gap each cause explains: the agent missed material a good answer needed, the label asks for more than a good answer needs, or the measure miscounted; only the first is the agent's to fix.
Treat a failure label in a log as a summary: read the transcripts behind it before designing the fix, and correct the label in the record when it understated what happened.
Anchor: none (because no checker estimates causes from transcripts); the record proposing a build names the transcripts read and the share of the gap each cause explains.

## Fingerprint what two arms compare, and print every field that differs

Tell two corpora apart by a fingerprint of their content, never by a count, since an edit can keep the count; where a side has no fingerprint, fall back and say a same-count change cannot be ruled out.
With each report, record the harness version, the model, tool, server, and plugin lists and the server and plugin error lists the session reports at start, and a fingerprint of the labels in force. Compare them between arms and print one line naming every compared field that differs, since print mode skips a bad settings file or server entry without failing.
When a label declares files interchangeable, count the group once in every measure that reads it.
Anchor: tests of this repo's own comparison code that feed it a same-count content edit, a changed label set, and a citation of two members of one group, and assert the first two are flagged and the group scores at most one.

## Don't

- Don't gate a pull request on a tier that costs money and answers differently every run.

Anchor: each prohibition inherits its rule's enforcement.
