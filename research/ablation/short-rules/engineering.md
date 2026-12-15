# Engineering

How this repo builds, checks, and reports what it found.

## Build the simplest thing that answers the question

Use the least machinery that answers the question, adding complexity only once it demonstrably improves the outcome. Check whether the platform already measures the thing, keep the offline path the default, and fold near-duplicate scripts into one.

## Keep one implementation per computation, and let the gate and the report share it

Compute each value once and have every surface read it, since separate copies eventually disagree. Generate every published figure and gate it in each surface, and derive types from the schema.

## Prove a check can fail before trusting that it passed

Before trusting a clean result, run a positive control with a known answer, since zero findings is also what a broken check prints. Paste the command and its output rather than asserting the result, and graduate a check only once it has caught a real case. Return null, not false, when a check cannot evaluate.

## Verify the served artifact, not the source

Check the bytes that ship, not the source: grep the built output for the literal after a value change, assert the new content present and the old content absent, and query the upstream rather than your cache. Test on the real client when a preview cannot reproduce the rendering.

## Validate the body before writing it, because a status code is not a content check

Validate a fetched payload before writing anything, since a failing source often returns success with an error body, and on rejection write neither the artifact nor its ledger row. After a scripted write to a structured column, read it back to confirm its stored type.

## Assert an invariant where its state is created, with a why and a remedy

Assert each invariant in code where its state is created, written as key, severity, title, why, remedy and check. Treat a cost limit as an invariant that fails the run.

## Make every waiver print its reason, and give an integrity gate none

Give every waiver in a config file a printed reason and scope it to one run; a one-off typed override must at least print that the check was skipped. Give a gate that protects an integrity claim no waiver at all.

## Read a missing field as missing, because absence is not confidence

Report an explicit false and an absent value as different outcomes, since merging them turns a data hole into a finding.

## Demote a gate that has been wrong before

Keep a checker's false-positive tally in the checker itself, and print its verdict as advisory once it has been wrong.

## Record a significant decision as a numbered, immutable record

Record each architecturally significant decision as a numbered file under `docs/decisions/` on a short template, and never edit a decided one: supersede it by number with a visible marker. Record a ruling apart from a measurement, so a change adopted despite a null result reads "adopted by ruling", never as improved.

## Land a build-time guard with the code it protects

Ship a guard in the same change as the code it protects, and open it by naming the failure class it catches. Run guards first, generators second, and the checks that need their output last.

## Search public prior art before building a tool, and record what you did not adopt

Look for an existing tool before writing one, and record what you evaluated and did not adopt with the deciding case. Enter a research recommendation in the plan as a hypothesis with a confidence and the test that could refute it; a null result keeps the status quo.

## Pin a framework default your output depends on, with the reason beside it

Pin any framework or adapter default your output depends on, with the reason in the config file, or in a sibling note where the format allows no comment. Justify a threshold with its range, give a temporary flag an expiry, and reference a scheduled job's tools by a version-stable path.

## Enumerate from the system of record, and fail hard on a missing member

Build a list by reading the system that defines it rather than typing its members, and fail loudly on a member that does not resolve. When told to remove something, find every surface in the source and the built output and remove them all in one pass. Date "new since" by first appearance in history, never by a last-modified field.

## Normalize against fixed anchors, never against the live population

State a share on a denominator that could produce the numerator, excluding the structurally ineligible or saying you did not, and hold that denominator fixed between runs.

## Make an error message teach the fix

Write an error that teaches the fix: print the working directory, the two states that disagree, and labelled remediations, and fail fast on missing config. In any CLI that writes, spends or calls a model, make `--help` print usage and do nothing, and make an unknown flag or bad value print usage and exit non-zero before any side effect; test both paths.

## Read config from the environment, and keep build, release, and run separate

Read all config and secrets from the environment, never the repo, list every key in `.env.example`, and fail at startup on a missing key. Keep build, release and run separate, never mutate a release, and use the same backing services in development and production.

## Keep shell for glue, and give every script that lives a check the gate runs

Use shell only for glue, moving a script into a checked language once it grows branching, parsing or state, and have the gate run each kept script's tests and its language's checker. Default to TypeScript or Python for new code with no existing stack and keep a repo's existing language; in TypeScript use strict mode, and where Node runs `.ts` directly, enable `erasableSyntaxOnly` and keep `tsc --noEmit` in the gate.
