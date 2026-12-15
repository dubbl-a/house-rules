# Testing

These rules cover the checks a repo runs on itself: the suite, the gates that guard the workflow, the snapshots that catch drift, and the controls that prove any of it still works.

## Give the agent a check it can run before you walk away

Ship one command that answers "did this work" with nobody watching, exiting non-zero on failure and chaining the suite, the guard tests and the repo checker, and name it in the root file. Where it is a project skill, name it `verify` and keep it in the repo's own skills directory, so the harness tells Claude to run it before a commit that changes code.

## Scale the pyramid to the repo you have, and route what the PR gate cannot afford

Keep many fast unit tests, fewer integration tests and very few end-to-end tests, and keep the pre-commit hook faster still. Route tests that need a database, network or secret to a scheduled run or a pipeline retro on a stated cadence. Shard a slow CPU-bound gated suite across jobs, after measuring it, before raising its timeout.

## Size the local gate for several sessions on one machine, and queue overlapping runs

Run local tests on a share of the cores, with an override, leaving CI's default alone, and once overlapping runs load the machine, put `scripts/house/gate-slot.mjs` in front of the gate so a further run waits for a slot. Before capping or speeding up a suite, run it at two concurrency levels and compare wall time with summed test time.

## Test the guard itself, as its own CI step

Test every hook, gate and guard script that protects the workflow, shipping the test in the change that introduces the guard, and run it as its own named CI step. Build the guard's trigger tokens inside the test rather than writing them out, so the test cannot trip the guard.

## Feed a real payload through the real wiring, and never re-implement the logic under test

Drive a test through the real entry point with a real payload, never a helper that restates the rule, and run a shipped script as a subprocess rather than importing its internals. For a hook, assert on the documented stdin payload, the exit code and stdout that parses as valid hook JSON. Never assert against a value the test computed the way the code does.

## Test behavior through the public interface, so a test changes only when a requirement changes

Assert on the state or result a call produces, not the calls made to get there, using real collaborators when they are fast and deterministic and doubles only for awkward ones such as a remote service. Before adding a test, look for one that already takes the same branch and add your input to it as a case; write a new test only for a branch no test reaches.

## Ship every gate with a positive control and a negative control

Commit a case the gate must fail beside a case it must pass, and run both in the same job, planting the real violation rather than describing it and cleaning up afterwards.

## Read the snapshot diff before accepting it, because a snapshot is a drift gate

Read a snapshot diff and say what changed before accepting it, and keep each snapshot small enough to read. Take both captures from the same checkout, key snapshots on a stable identity rather than a generated class name, and commit the rendered artifact so the gate can re-render and diff it.

## Quarantine a flaky test loudly, and never retry it into silence

Fix a flaky test's root cause first; otherwise move it to a named quarantine list the run reports, with an owner, a deadline and an exit condition, and never delete it or retry it silently. Rerun a claimed fix enough times to show the flake is gone before taking it out. Make a skipped test say so and name where it does run, and pin a check on a live upstream to a recorded fixture inside the gate.

## Delete a test with the code it covered, and prove a test redundant before removing it as a duplicate

Delete a test in the same change that removes the code it covered. Before removing a test as a duplicate, name the test that still covers it and show that test failing on the same defect with a planted fault; never shrink a suite by coverage, and never remove one half of a positive and negative control pair.

## Fix the test smells that hide what broke, not the ones a detector counts

Fix a test that checks several behaviors at once or makes many assertions with no message saying which failed, and review a new test for these smells in the change that adds it. Treat a smell detector's count as unreliable triage input, not a backlog.

## Treat coverage as a search-light, never as a target

Use coverage to find code nothing exercises, reading the uncovered branches in the change under review, and never set it as a gate target. Check a path that matters with a planted fault or mutation, since a covered line is not a tested one.

## Mirror the module layout in the test tree, and keep each fixture beside its test

Name each test file after the module it mirrors, keep each fixture beside the test that uses it, and have each test build and remove its own throwaway workspace. Share setup only where it does not hide what a test depends on.

## Explain a test-runner config quirk in the config, with the incident that produced it

Write the reason for a non-obvious test-runner setting beside it in the config, naming the failure that produced it and what breaks without it.

## Keep a demoted check running, reported, and counted

Keep a demoted check running in the suite rather than deleting it, print its false-positive tally, and count advisory results separately from failures in the run summary.
