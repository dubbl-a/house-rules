# Evals

How this repo measures: the eval tier and its graders, the answer key, the verdicts and numbers a measurement reports, and the session an instrument drives.

## Split deterministic tests from model-behavior evals, and give each its own budget and cadence

Keep the free, deterministic tests in the merge gate, and run the paid, nondeterministic eval tier nightly or on demand under its own cost ceiling and score threshold, never as a merge blocker, since a paid gate that is wrong gets switched off.

## Prove an eval can fail, then grade it with the cheapest grader that can

Read the delta between the with and without arms as the measurement, and refuse the number when the arms do not diverge. Write cases from failures you actually watched, before the rule text. Use a deterministic grader wherever one can settle the case and a model judge only where none can, and read the transcripts before trusting the score.

## Never let a gate mint the answer key it grades against

Keep the answer key independent of the tool it grades, and never hand-edit generated data to make its gate pass. List every passage that states each fact as an alternate in the key, since a one-source key marks a correct answer citing another source as a miss. Pre-register a tuning sweep before running it, and audit the corpus for missing positives.

## Report NOT EVALUABLE and NOT MEASURED rather than a fabricated zero

Give a gate a NOT EVALUABLE verdict and a null for an unmeasured number, never an unearned pass or an invented zero; zero samples is a failure. Score a print-mode run that hit its spend or turn cap, errored before answering, or returned no structured output as NOT EVALUABLE, not as wrong. When comparing two systems, record the mode each ran in and pass only when both ran the mode under test.

## Show the ratio and the sample, because one number is never the accuracy

Publish a rate as a ratio with its sample size and estimand, and never average or compare different estimands. Report an agent-driven eval as passes over runs, per model, from several runs of each question. Report a case read to write a fix as a fit check, apart from the held-out cases, and judge the change on the held-out ones.

## Make a measuring instrument reproducible

Seed sampling so two runs produce byte-identical fixtures, and compute and validate everything a paid instrument records before its first paid call. When it drives an agent, pin the bare non-interactive invocation (or the leanest one the login allows), a turn cap and a spend cap, and record the pricing basis beside any cost. Move the baseline in the same change that moves the numbers, and treat a holdout as spent once validated against.

## Evaluate the path a session actually takes

Score the path everyday sessions take, not a tuned path nobody uses. Tell the eval session about its environment in an appended system prompt, never by editing the skill under test or replacing the default prompt, and where the instrument's mode skips something daily sessions see, pass it explicitly or say the score covers explicit invocation only.

## Deny the eval session what the project allows, and fail a run whose results contain the key

Pass every project allow, skill tool grant and server the eval does not itself grant as a command-line deny, and turn off project hooks it does not measure, since print mode uses them even in an untrusted folder. Fail any run whose tool results contain the answer key. Make the instrument's tests replace the session spawn with one that throws, and re-score from saved transcripts beside the original report, never over it.

## Count what the agent did, not only whether it passed

Print the tool-call mix per arm (searches, document opens, shell reads, verification calls) beside the outcome measures, and read it before adopting a change.

## Split a score gap into its causes from the transcripts before building to close it

Before building to close a score gap, read the failing transcripts and estimate how much each cause explains: the agent missed needed material, the label asks for too much, or the measure miscounted; only the first is the agent's to fix. Correct a failure label in the record when the transcripts show it understated what happened.

## Fingerprint what two arms compare, and print every field that differs

Tell two corpora apart by a content fingerprint, never by a count. Record with each report the harness version, the model, tool, server and plugin lists and their error lists, and a fingerprint of the labels, and print one line naming every field that differs between arms. Count a group of files a label declares interchangeable once.
