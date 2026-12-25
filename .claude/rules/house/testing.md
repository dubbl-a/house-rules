---
paths:
  - "**/tests/**"
  - "**/*.test.*"
  - "tests/**"
  - ".github/workflows/**"
---
<!-- house-managed v0.32.0 module=testing source=modules/testing/rules/testing.md body-sha256=1a8a8aa749df0273ef54dd927685655b0a37fce234ecc655e29f4611e4d91876 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- Source vendored by /house-rules:sync -->
# Testing

These rules cover the checks a repo runs on itself. The evals that measure a rule's effect, and the measurement rules they share, live in evals.md.
Background and evidence: the same heading in the house-rules package's `docs/handbook/testing.md`.

## Give the agent a check it can run before you walk away

Ship one command that answers "did this work" with nobody watching: it exits non-zero on failure, chains the suite, the guard tests, and the repo checker, and is named in the root file so an agent finds it.
When the repo ships it as a project skill, name the skill `verify` and keep it in the repo's own skills directory: the harness then tells Claude to run it before each commit, docs-only and tests-only commits excepted, and a `verify` skill a plugin supplies does not trigger this.
Anchor: a single `verify` script that runs the suite, the hook harness, and the checker in one pass.

## Scale the pyramid to the repo you have, and route what the PR gate cannot afford

Keep many fast unit tests, fewer integration tests, and very few end-to-end tests, because a slow suite quietly stops being run.
Route the tests wanting a database, a network, or a secret to a scheduled run or to a pipeline retro, so they still run on a stated cadence.
Keep the pre-commit hook faster still and push everything else to CI, because a slow hook gets bypassed.
Shard a CPU-bound gated suite across jobs before raising its timeout, after measuring it as the next rule says, and state the minutes trade-off. Where database tests sit in the gate by deviation, build the migrated schema once per run or per process, never per test.
Anchor: the pr-checks template at `plugins/house/templates/pr-checks.yml`, which `house render --apply` offers once, where the file is absent (`--scaffold` offers it again); nothing checks the tiering or the routing.

## Size the local gate for several sessions on one machine, and queue overlapping runs

Run local tests on a share of the cores with an override, leaving CI's own default alone, because several agent sessions run the gate on one machine at once.
A per-run cap cannot bound overlapping runs, so once they load the machine put `scripts/house/gate-slot.mjs` in front of the gate, which makes a further run wait for a slot.
Measure before capping or speeding up a suite: run it at two concurrency levels and compare wall time with summed test time, since a cap costs wall time only where the extra workers were shortening the run.
Anchor: `scripts/house/gate-slot.mjs`; nothing checks that an adopter wires it or caps its local workers.

## Test the guard itself, as its own CI step

Test the hook, the gate, and the guard script that protect the workflow, because code that decides whether a change may land deserves a test more than the code it guards.
Run the guard's own test as its own named step, so a guard failure does not read as an unrelated red.
Ship a guard with its own test in the change that introduces it, and build the guard's literal trigger tokens inside the test instead of writing them out, so the test cannot trip the guard.
Anchor: the repo's own guard test; the pr-checks template runs a hooks test as its own step only if the repo defines one.

## Feed a real payload through the real wiring, and never re-implement the logic under test

Drive the test through the real entry point with a real payload, never through a helper that restates the rule or against a value the test computed the way the code computes it, because two copies of one rule pass together whenever both are wrong.
Assert on the contract the harness itself reads: the documented event payload on stdin, the exit code whose blocking meaning the hooks reference fixes per event, and stdout that decides only when it parses as JSON passing the hook output schema, since a malformed decision is a non-blocking error that lets the action through.
Run a shipped script as a subprocess rather than importing its internals when the shipped script is what you mean to test.
Anchor: the repo's own hook test.

## Test behavior through the public interface, so a test changes only when a requirement changes

Assert on the state or result a call produces, never on the calls made to get there, because a test that breaks on a refactor that changed no behavior is a defect in the test.
Before adding a test, look for one that already takes the same branch of the code and add the new input to it as a case. Write a new test only for a branch or requirement no test reaches, because a repeat adds reading and run time and catches nothing new.
Prefer a real collaborator when it is fast and deterministic. A double is right for an awkward or non-deterministic one such as a remote service, and an interaction assertion is right where the behavior has no observable state (whether a cache was hit).
Anchor: review of the diff; no checker can tell whether a test reaches past the interface.

## Ship every gate with a positive control and a negative control

Commit the case the gate must fail, with the violation planted and not just described, beside the case it must pass, and run both in the same job, because a suite of passing cases cannot tell a working check from one that always passes.
Anchor: the paired cases the repo commits for its own gates; the canary self-test github.md names for the secret scanner is the one control that ships.

## Read the snapshot diff before accepting it, because a snapshot is a drift gate

Say what changed before accepting a new snapshot, because one accepted unread turns the gate into a rubber stamp, and keep each snapshot small enough to review.
Take both captures from the same checkout, confirm the working tree actually changed between them, suppress only provably identical deltas, and key a snapshot on a stable identity rather than on a generated class name that moves every build.
Commit the rendered artifact and let the gate re-render and diff it, so drift fails in the pull request instead of on whichever machine happened to run the generator.
Anchor: a re-render-and-diff step in the pr-checks template at `plugins/house/templates/pr-checks.yml`.

## Quarantine a flaky test loudly, and never retry it into silence

Fix the root cause of a flaky test first. When that cannot happen now, move it into a named quarantine list that the run reports, with an owning team, an exit deadline, and the condition for taking it back out; do not delete it, because deletion turns an intermittent defect into nothing.
A retry is acceptable when a pass after a failure is recorded as a flake and routed to the quarantine list and its owner; a retry that leaves no trace is not.
Before taking a test out of quarantine, rerun it enough times to show the flake is gone.
A test skipped when a database, a tool, or a build is missing says so in the run output and names where it does run; one that also skips in CI never runs anywhere.
Pin a check that depends on a live upstream to a recorded fixture inside the gate and run the live version on its own cadence, because a red that turns on someone else's uptime teaches the reader to ignore red.
Review the quarantine list on a cadence, because a quarantined test nobody reviews gets forgotten.
Anchor: none (because quarantine membership and its removal condition are editorial calls; the list printed by the run is the control)

## Delete a test with the code it covered, and prove a test redundant before removing it as a duplicate

Delete a test in the same change that removes the code it covered.
Before removing a test as a duplicate, name the test that still covers its behavior and show that covering test fail on the defect the removed one caught, with a planted fault or a mutation, because a test judged redundant sometimes held coverage nothing else did. Treat a reduction tool's output as a filter and not a verdict.
Do not shrink a suite by coverage, since that loses real fault detection even when the coverage loss looks small; when the goal is speed, move or remove a few long-running tests rather than many cheap ones.
Never remove one of a positive and negative control pair without the other.
Anchor: the planted-fault run shown in the change, read in review; nothing checks that a redundancy claim holds.

## Fix the test smells that hide what broke, not the ones a detector counts

Fix a test that checks several behaviors at once and a test that asserts many things with no message saying which one failed, because those cost a reader the answer to what broke, and do not read the rest as harmless.
Treat a smell detector's output as unreliable triage input, neither a backlog nor a severity ranking, since clearing its count can spend effort on the wrong tests.
Anchor: none (because which smell is worth fixing is an editorial call; a red whose output names its cause is the control)

## Treat coverage as a search-light, never as a target

Use coverage to find code that nothing exercises, and never set it as a target, because tests then get written for the number rather than for the behavior.
Read the uncovered branches rather than the summary figure, and take a coverage threshold back out of the gate once it starts producing assertion-free tests.
Read coverage on the change under review, what the diff adds that nothing runs. A covered line is not a tested line, since code can be deleted with every test still passing, so check a path that matters with a planted fault or a mutation.
Anchor: none (because coverage here is read as a report and not gated)

## Mirror the module layout in the test tree, and keep each fixture beside its test

Name each test file after the module it mirrors, because a reader who cannot find the test for a file writes a second one.
Let a test build its own throwaway workspace instead of sharing one, and remove it when the test ends, so no case inherits state from the case before it and runs do not pile up in the temp folder.
Share setup only where that does not hide what a test depends on; a little duplication that lets a test read whole is better.
Regenerate a sampled fixture from its source under a seed rather than curating it by hand, and commit a hand-authored fixture with a header saying how its cases were chosen and from what sources.
Anchor: the test tree itself, read in review; nothing checks that it mirrors the modules.

## Explain a test-runner config quirk in the config, with the incident that produced it

Write the reason for a non-obvious test-runner setting beside it in the config file, naming the failure that produced it and what breaks without it, because the next reader deletes an unexplained value.
Anchor: the comment beside the setting, read in review; nothing checks that one is there.

## Keep a demoted check running, reported, and counted

Keep a demoted check inside the suite rather than deleting it, and print its false-positive tally in the run output, because a red that is usually wrong trains the reader to skip every red.
Count advisory results separately from failures in the run summary, so a growing advisory tier stays visible.
Anchor: the checker's run summary counts findings and warnings separately; nothing checks that an adopter's suite keeps a demoted check or prints its tally.

## Don't

- Don't hand a change back for review with no command the reviewer can run.

Anchor: each prohibition inherits its rule's enforcement.
