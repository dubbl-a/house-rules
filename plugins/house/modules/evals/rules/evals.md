<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's docs/handbook/evals.md. -->
# Evals

## Split deterministic tests from model-behavior evals, and give each its own budget and cadence

Keep the free, deterministic tests in the merge gate. Run the paid, nondeterministic evals nightly or on demand, never as a gate on a pull request, under the runner's own cost ceiling and score threshold and on a cadence a person can pause.
<!-- Anchor: the repo's eval suite. -->

## Prove an eval can fail, then grade it with the cheapest grader that can

Let the runner set up the with and without arms and repeat each case. Read the delta as the measurement, and refuse the number when the arms do not diverge. Write the cases from failures you watched happen, before the prose, then only enough rule text to pass them. Give each case its own graders and threshold, and compare arms that differ in one thing only.
Start from the runner's deterministic grader types and use a model judge only for what none of them can settle. Have the grader flag an assertion too easy to satisfy, and read the transcripts before you trust the number.
<!-- Anchor: the repo's eval cases, which carry their own graders and thresholds and compare arms that differ in one thing only. -->

## Never let a gate mint the answer key it grades against

Keep the answer key independent of the thing graded: record the label source on every fixture row, and have the gate refuse a key written by the tool it grades. Never hand-edit generated data to make its gate pass. Pre-register a tuning sweep in the tool's own header first. Audit how the corpus was assembled, since one missing its positives scores every candidate perfectly. Treat a clean validation as the moment to check the key, and defer to no label source.
Score a task taken from real use mechanically, by grounding and attribution checks with no hand-written key, and record whose words the question is.
List in an answer key every passage that states each fact (alternates), merge overlapping items, and re-check for alternates when the corpus grows. Only the key's human author accepts an alternate, and the scorer normalizes equivalent location forms.
<!-- Anchor: every fixture row carries its label source, and the gate refuses a key written by the tool it grades. -->

## Report NOT EVALUABLE and NOT MEASURED rather than a fabricated zero

Give a gate a NOT EVALUABLE verdict, and never let it print an unearned pass. Zero samples is a failure. Report a source gap as its own outcome, and treat an errored verify phase as unverified rather than trusting its empty findings list.
Treat a print-mode run as NOT EVALUABLE, not as a wrong answer, when it hit its spend cap or turn cap, ended on an error before answering (including an auth failure that print mode returns as the result text), or returned no structured output field. Claude Code's eval runner scores a run that ends on an API error as 0 without grading it, so read that 0 as NOT EVALUABLE.
Emit a null delta when a number was not measured, and warn rather than fail when the local copy is only a worksheet.
When a gate compares two systems, record the mode each ran in (full, fallback, partial) and pass only when both ran the mode under test, since two identical fallbacks are NOT EVALUABLE, never equal.
<!-- Anchor: a verdict set that includes NOT EVALUABLE and a null-delta sentinel; Claude Code's eval runner scores a run that ends on an API error as 0 without grading it, so read that 0 as NOT EVALUABLE. -->

## Show the ratio and the sample, because one number is never the accuracy

Publish a rate as a ratio with its sample size and its estimand attached, and have the measurement harness print n beside every rate and refuse to combine two estimands. Never average disagreeing estimands or quote one conditional against another. Filter before publishing a count, print the true total under any capped list, label a dataset a floor when amendments will move it, keep the caveat attached, prefer a measured floor and ceiling to a modelled point, and measure recall rather than assume it.
Report an agent-driven eval as passes over runs, per model, from more than one run of each question.
Score a case read to write a fix as a fit check, reported apart from the held-out cases, and judge the change on the cases nobody read.
<!-- Anchor: the measurement harness prints n beside every rate and refuses to combine two estimands. -->

## Make a measuring instrument reproducible

Seed the sampling so two initializing runs are byte-identical, and assert in `tests/` that a seeded regeneration is. Compute and validate everything a spending instrument will record (counts, fingerprints, config, output paths) before its first paid call.
Regenerate a sampled fixture from its source under a seed instead of curating it, and commit a hand-authored case set with a header saying how its cases were chosen and from what sources.
Treat a holdout as spent once validated against, require a byte-identical parity diff when a formula changes, and log every assumption behind a modelled number with its re-pull command. Move the baseline in the change that moves the numbers, with the why in the PR, and read growth in reviewer-corrected labels as decay of the key rather than improvement.
When the instrument drives an agent, pin the bare non-interactive invocation that skips ambient discovery. Where bare mode cannot authenticate, pin the leanest invocation the login allows: the strict server-config flag, project-only setting sources, auto memory turned off separately, an explicit tool list, and the deny-by-default permission mode with an allowlist. Pin a turn cap and a spend cap.
Record the pricing basis beside any reported cost. A resumed run's reported cost includes its earlier runs.
<!-- Anchor: seeded regeneration asserted byte-identical in `tests/`. -->

## Evaluate the path a session actually takes

Score the path everyday sessions use; when the instrument and daily use diverge, measure the one in use or move the tuning there.
Tell the eval session about its environment in an appended system prompt, not by editing the skill under test or by replacing the default prompt.
Where the instrument's mode skips something daily sessions see, such as skill discovery, the skills list, a typed keyword, or the instruction files bare mode leaves unloaded, pass it explicitly or say the score covers explicit invocation only.
<!-- Anchor: none (because which path is in use is read from session logs and habit). -->

## Deny the eval session what the project allows, and fail a run whose results contain the key

Where the repo's own driver starts the session, rather than Claude Code's eval runner, which loads no project configuration, pass every project allow, project skill tool grant, and project server the eval does not itself grant as a command-line deny, and turn off from the command line any project hook the eval does not measure. Do so even in a folder never trusted, where a print-mode run still uses the project's skill grants, servers, hooks, and env block.
Detect answer-key contamination from tool results, not only tool inputs, and have the scorer fail closed any run whose tool output contains the key.
In the instrument's own tests, replace the session spawn with one that throws, so no test can start a real session.
Keep every transcript and re-score from the saved ones when scoring changes, writing beside the original report and never over it.
<!-- Anchor: the instrument's own tests, which stub the session spawn, and its scorer, which fails a run on the key in any tool result; Claude Code's own eval runner loads no project configuration, so the deny matters where the repo's own driver starts the session. -->

## Count what the agent did, not only whether it passed

Print the tool-call mix per arm, such as searches, document opens, shell reads, and verification calls, beside the outcome measures, and write a test asserting that both arms carry a tool-call count.
<!-- Anchor: a test asserting that both arms carry a tool-call count. -->

## Split a score gap into its causes from the transcripts before building to close it

Read the failing transcripts and estimate how much of a gap each cause explains: the agent missed material a good answer needed, the label asks for more than a good answer needs, or the measure miscounted; only the first is the agent's to fix.
Read the transcripts behind a failure label in a log before designing the fix, and correct the label in the record when it understated what happened.
In the record proposing a build, name the transcripts read and the share of the gap each cause explains.
<!-- Anchor: none (because no checker estimates causes from transcripts); the record proposing a build names the transcripts read and the share of the gap each cause explains. -->

## Fingerprint what two arms compare, and print every field that differs

Tell two corpora apart by a fingerprint of their content, never by a count. Where a side has no fingerprint, fall back to the count and say a same-count change cannot be ruled out.
With each report, record the harness version, the model, tool, server, and plugin lists and the server and plugin error lists the session reports at start, and a fingerprint of the labels in force. Compare them between arms and print one line naming every compared field that differs.
When a label declares files interchangeable, count the group once in every measure that reads it.
Write tests that feed this repo's own comparison code a same-count content edit, a changed label set, and a citation of two members of one group.
<!-- Anchor: tests that feed this repo's own comparison code a same-count content edit, a changed label set, and a citation of two members of one group. -->
