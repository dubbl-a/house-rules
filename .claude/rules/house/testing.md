---
paths:
  - "**/tests/**"
  - "**/*.test.*"
  - "tests/**"
  - ".github/workflows/**"
---
<!-- house-managed v0.33.1 module=testing source=modules/testing/rules/testing.md body-sha256=00e0d1fa563f6c2409dd7be6242d4f3f22aea58ccb4bda4428742b278e05076d DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/testing.md`. -->
# Testing

The evals that measure a rule's effect, and the measurement rules they share, live in evals.md.

## Give the agent a check it can run before you walk away

Ship one command, a `verify` script, that answers "did this work" with nobody watching: it exits non-zero on failure, chains the suite, the guard tests, and the repo checker, and is named in the root file. Never hand a change back for review without a command the reviewer can run.
When the repo ships it as a project skill, name the skill `verify` and keep it in the repo's own skills directory, not a plugin's, so the harness can tell Claude to run it before a commit.
<!-- Anchor: the repo's own `verify` script. -->

## Scale the pyramid to the repo you have, and route what the PR gate cannot afford

Keep many fast unit tests, fewer integration tests, and very few end-to-end tests.
Route the tests wanting a database, a network, or a secret to a scheduled run or to a pipeline retro, on a stated cadence.
Keep the pre-commit hook faster still and push everything else to CI.
Shard a CPU-bound gated suite across jobs before raising its timeout, after measuring it as the next rule says, and state the minutes trade-off. Where database tests sit in the gate by deviation, build the migrated schema once per run or per process, never per test.
<!-- Anchor: the pr-checks template at `plugins/house/templates/pr-checks.yml`; nothing checks the tiering or the routing. -->

## Size the local gate for several sessions on one machine, and queue overlapping runs

Run local tests on a share of the cores with an override, leaving CI's own default alone.
Once overlapping runs load the machine, put `scripts/house/gate-slot.mjs` in front of the gate.
Measure before capping or speeding up a suite: run it at two concurrency levels and compare wall time with summed test time, since a cap costs wall time only where the extra workers were shortening the run.
<!-- Anchor: `scripts/house/gate-slot.mjs`; nothing checks that a repo wires it or caps its local workers. -->

## Test the guard itself, as its own CI step

Test the hook, the gate, and the guard script that protect the workflow, and run the guard's own test as its own named CI step.
Ship a guard with its test in the change that introduces it, and build the guard's literal trigger tokens inside the test instead of writing them out, so the test cannot trip the guard.
<!-- Anchor: the repo's own guard test; the pr-checks template runs a hooks test as its own step only if the repo defines one. -->

## Feed a real payload through the real wiring, and never re-implement the logic under test

Drive the test through the real entry point with a real payload, never through a helper that restates the rule or against a value the test computed the way the code computes it.
Assert on the contract the harness itself reads: the documented event payload on stdin, the exit code as the hooks reference defines it for that event, and stdout, which decides only when it is JSON that passes the hook output schema.
When the shipped script is what you mean to test, run it as a subprocess rather than importing its internals.
<!-- Anchor: the repo's own hook test. -->

## Test behavior through the public interface, so a test changes only when a requirement changes

Assert on the state or result a call produces, never on the calls made to get there. A test that breaks on a refactor that changed no behavior is a defect in the test.
Before adding a test, look for one that already takes the same branch of the code and add the new input to it as a case. Write a new test only for a branch or requirement no test reaches.
Prefer a real collaborator when it is fast and deterministic, and use a double for an awkward or non-deterministic one such as a remote service. Assert on an interaction where the behavior has no observable state (whether a cache was hit).
<!-- Anchor: review of the diff. -->

## Ship every gate with a positive control and a negative control

Commit the case the gate must fail, with the violation planted and not just described, beside the case it must pass, and run both in the same job.
<!-- Anchor: the paired cases the repo commits for its own gates. -->

## Read the snapshot diff before accepting it, because a snapshot is a drift gate

Say what changed before accepting a new snapshot, and keep each snapshot small enough to review.
Take both captures from the same checkout, confirm the working tree actually changed between them, suppress only provably identical deltas, and key a snapshot on a stable identity rather than on a generated class name.
Commit the rendered artifact and let the gate re-render and diff it, in a script named `check:snapshots`.
<!-- Anchor: the repo's own `check:snapshots` script, which the pr-checks template at `plugins/house/templates/pr-checks.yml` runs only if it is defined. -->

## Quarantine a flaky test loudly, and never retry it into silence

Fix the root cause of a flaky test first. When that cannot happen now, move it into a named quarantine list that the run reports, with an owning team, an exit deadline, and the condition for taking it back out; do not delete it.
Retry only where a pass after a failure is recorded as a flake and routed to the quarantine list and its owner.
Before taking a test out of quarantine, rerun it enough times to show the flake is gone.
A test skipped when a database, a tool, or a build is missing says so in the run output and names where it does run; one that also skips in CI never runs anywhere.
Pin a check that depends on a live upstream to a recorded fixture inside the gate and run the live version on its own cadence.
Review the quarantine list on a cadence.
<!-- Anchor: none (because quarantine membership is an editorial call) -->

## Delete a test with the code it covered, and prove a test redundant before removing it as a duplicate

Delete a test in the same change that removes the code it covered.
Before removing a test as a duplicate, name the test that still covers its behavior and show in the change that this covering test fails on the defect the removed one caught, with a planted fault or a mutation. Treat a reduction tool's output as a filter and not a verdict.
Do not shrink a suite by coverage, even when the coverage loss looks small. When the goal is speed, move or remove a few long-running tests rather than many cheap ones.
Never remove one of a positive and negative control pair without the other.
<!-- Anchor: the planted-fault run shown in the change, read in review; nothing checks that a redundancy claim holds. -->

## Fix the test smells that hide what broke, not the ones a detector counts

Fix a test that checks several behaviors at once and a test that asserts many things with no message saying which one failed, and do not read the rest as harmless.
Treat a smell detector's output as unreliable triage input, neither a backlog nor a severity ranking.
<!-- Anchor: none (because which smell is worth fixing is an editorial call) -->

## Treat coverage as a search-light, never as a target

Use coverage to find code that nothing exercises.
Read the uncovered branches rather than the summary figure, and take a coverage threshold back out of the gate once it starts producing assertion-free tests.
Read coverage on the change under review. A covered line is not a tested line, so check a path that matters with a planted fault or a mutation.
<!-- Anchor: none (because coverage here is read as a report and not gated) -->

## Mirror the module layout in the test tree, and keep each fixture beside its test

Name each test file after the module it mirrors.
Let a test build its own throwaway workspace instead of sharing one, and remove it when the test ends.
Share setup only where that does not hide what a test depends on.
Regenerate a sampled fixture from its source under a seed rather than curating it by hand, and commit a hand-authored fixture with a header saying how its cases were chosen and from what sources.
<!-- Anchor: the test tree itself, read in review. -->

## Explain a test-runner config quirk in the config, with the incident that produced it

Write the reason for a non-obvious test-runner setting beside it in the config file, naming the failure that produced it and what breaks without it.
<!-- Anchor: the comment beside the setting, read in review. -->

## Keep a demoted check running, reported, and counted

Keep a demoted check inside the suite rather than deleting it, and print its false-positive tally in the run output.
Count advisory results separately from failures in the run summary.
<!-- Anchor: the checker's run summary counts findings and warnings separately; nothing checks the repo's own suite for this. -->
