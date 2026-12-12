---
paths:
  - "**/tests/**"
  - "**/*.test.*"
  - "tests/**"
  - ".github/workflows/**"
---
<!-- house-managed v0.25.7 module=testing source=modules/testing/rules/testing.md body-sha256=f898a1df2cb6a0836f7865777bf0f30f530e980299721b07b4be668672f93566 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
# Testing

These rules cover the checks a repo runs on itself: the suite, the gates that guard the workflow, the snapshots that catch drift, and the controls that prove any of it still works. Each rule names what enforces it, or says plainly that nothing does. The evals that measure a rule's effect, and the measurement rules they share, live in evals.md.

## Give the agent a check it can run before you walk away

Ship one command that answers "did this work" with nobody watching, exiting non-zero on failure and chaining the suite, the guard tests, and the repo checker, and name it in the root file so an agent finds it without being told; when the repo ships it as a project skill, name the skill `verify`, since the harness then tells Claude to run it before each commit, docs-only and tests-only commits excepted, and a `verify` skill a plugin supplies does not trigger this, so keep it in the repo's own skills directory; making it enforced rather than advised is claude-code-hooks.md's hook ladder.
Anchor: a single `verify` script that runs the suite, the hook harness, and the checker in one pass, so one command covers the tree.
Receipts: `docs/handbook/testing.md#give-the-agent-a-check-it-can-run-before-you-walk-away`

## Scale the pyramid to the repo you have, and route what the PR gate cannot afford

Keep many fast unit tests, fewer integration tests, and very few end-to-end tests, because the slow tier is where a suite quietly stops being run at all.
Route what the gate cannot afford, the tests wanting a database, a network, or a secret, to a scheduled run or to a pipeline retro, so the slow tier still runs somewhere on a stated cadence. What the gate itself may hold, and what it must name as ungated, is github.md's rule.
Keep the pre-commit hook faster still and push everything else to CI, because a slow hook gets bypassed and then disabled.
Shard a CPU-bound gated suite across jobs before raising its timeout, after measuring it as the next rule says, and state the minutes trade-off. Where database tests sit in the gate by deviation, build the migrated schema once per run or per process, never per test.
Anchor: the pr-checks template at `plugins/house/templates/pr-checks.yml`, whose steps need no credential and whose header names what is deliberately left ungated; `house render --apply` writes it only where it is absent, and either not offered before or run with --scaffold, and nothing checks the tiering or the routing afterwards.
Receipts: `docs/handbook/testing.md#scale-the-pyramid-to-the-repo-you-have-and-route-what-the-pr-gate-cannot-afford`

## Size the local gate for several sessions on one machine, and queue overlapping runs

Several agent sessions run the local gate on one machine at once and a per-run cap cannot bound overlapping runs, so run local tests on a share of the cores with an override, leaving CI's own default alone, and once overlapping runs load the machine put `scripts/house/gate-slot.mjs` in front of the gate so a further run waits for a slot.
Measure before capping or speeding up a suite: run it at two concurrency levels and compare wall time with summed test time, since a cap costs wall time only where the extra workers were shortening the run.
Anchor: `scripts/house/gate-slot.mjs`, which the testing module ships and this package's own `verify` runs its suites behind; nothing checks that an adopter wires it or caps its local workers.
Receipts: `docs/handbook/testing.md#size-the-local-gate-for-several-sessions-on-one-machine-and-queue-overlapping-runs`

## Test the guard itself, as its own CI step

Test the hook, the gate, and the guard script that protect the workflow, because code that decides whether a change is allowed to land deserves a test more than the code it guards.
The harness makes a hook the thing that actually blocks, and the eval runner will load a plugin's own hooks inside an isolated run, yet the only native test runner covers a mod's hooks module, so for a command hook or guard script the guard's own test is the only standing proof that it still fires.
Run the guard's own test as its own named step rather than folding it into the main suite, so a guard failure reads as a guard failure and not as an unrelated red; the gate's step list is github.md's.
Ship a guard with its own test in the change that introduces it, and build the guard's literal trigger tokens inside the test instead of writing them out, so the test cannot trip the guard it is exercising.
Anchor: `tests/hooks/run.sh`, this package's guard test, run as its own step beside the suite; it and the main-module guard's test run only in this package, so an adopter writes the equivalent for their own guard, and the pr-checks template runs a hooks test as its own step only if the adopter defines one.
Receipts: `docs/handbook/testing.md#test-the-guard-itself-as-its-own-ci-step`

## Feed a real payload through the real wiring, and never re-implement the logic under test

Drive the test through the real entry point with a real payload, never through a helper that restates the rule, because two copies of one rule pass together whenever both are wrong.
Assert on the contract the harness itself reads: the documented event payload on stdin, the exit code whose blocking meaning the hooks reference fixes per event, and stdout that decides only when it parses as JSON passing the hook output schema, since a malformed decision is a non-blocking error that lets the action through. A test that reaches past the entry point proves only that the internals agree with themselves.
Never assert against a value the test computed the way the code computes it, and run a shipped script as a subprocess rather than importing its internals when the shipped script is what you mean to test. Authoring the hook this drives, and failing it closed, are claude-code-hooks.md's.
Anchor: `tests/hooks/run.sh`, which pipes a real event payload into this package's real hook script and asserts its stdout and exit code without restating any of its matching logic; it runs only in this package, so an adopter writes the equivalent for their own hook.
Receipts: `docs/handbook/testing.md#feed-a-real-payload-through-the-real-wiring-and-never-re-implement-the-logic-under-test`

## Test behavior through the public interface, so a test changes only when a requirement changes

Assert on the state or result a call produces, never on the calls made to get there, because a test that breaks on a refactor that changed no behavior is a defect in the test, and that brittleness is a main maintenance cost of a suite. Before adding a test, look for one that already takes the same branch of the code and add the new input to it as a case, and write a new test only for a branch or requirement no test reaches, because agents add tests far more often than they remove them and a test that repeats a covered branch adds reading and run time and catches nothing new.
Prefer a real collaborator when it is fast and deterministic, because a test coupled to how the code works breaks when the code is reworked; a double is right for an awkward or non-deterministic collaborator such as a remote service, and some behavior has no observable state (whether a cache was hit), so an interaction assertion is the right check there. Feeding a hook a real payload, the rule above, is the same obligation for one kind of entry point.
Anchor: `tests/cli-house.test.mjs`, whose header has every test drive the real CLI as a subprocess against a throwaway repo and assert on what it prints and exits with, never on its internals; whether a test reaches past the interface is an editorial call no checker can look up, so an adopter holds this by review.
Receipts: `docs/handbook/testing.md#test-behavior-through-the-public-interface-so-a-test-changes-only-when-a-requirement-changes`

## Ship every gate with a positive control and a negative control

Commit the case the gate must fail beside the case it must pass, and run both in the same job, because a suite of passing cases cannot tell a working check from one that always passes.
Plant the violation the gate is meant to catch instead of describing it, and have the run clean up after itself, so the proof lives in the suite rather than in a memory of having once tried it.
Proving a check can fail before trusting that it passed is the general form, and it lives in engineering.md; this rule is the suite-level obligation to carry both controls as committed cases.
Anchor: in this package, `tests/check/` gives every checker family a well-formed case and a planted-violation case, agent-config's among the workflows tests, and the eval case `positive-and-negative-control` covers the rule; neither runs in an adopter, who commits the paired cases for their own gates. The canary self-test github.md names for the secret scanner is the one control that ships.
Receipts: `docs/handbook/testing.md#ship-every-gate-with-a-positive-control-and-a-negative-control`

## Read the snapshot diff before accepting it, because a snapshot is a drift gate

Read the diff a snapshot gate prints and say what changed before accepting the new snapshot, because accepting it unread turns a drift gate into a rubber stamp.
Keep each snapshot small enough that a reader can hold its diff in mind, since a snapshot nobody can read is accepted rather than reviewed.
Take both captures from the same checkout, confirm the working tree actually changed between them, suppress only provably identical deltas, and key a snapshot on a stable identity rather than on a generated class name that moves every build.
Commit the rendered artifact and let the gate re-render and diff it, so drift fails in the pull request instead of on whichever machine happened to run the generator.
Anchor: a re-render-and-diff step in the pr-checks template at `plugins/house/templates/pr-checks.yml`, run against the rendered artifact committed in the repo.
Receipts: `docs/handbook/testing.md#read-the-snapshot-diff-before-accepting-it-because-a-snapshot-is-a-drift-gate`

## Quarantine a flaky test loudly, and never retry it into silence

Fix the root cause of a flaky test first; when that cannot happen now, move it into a named quarantine list that the run reports, with an owning team, an exit deadline, and the condition for taking it back out, because a quarantine is a holding state and not a resting place, a deletion converts an intermittent defect into nothing, and a retry nobody sees converts it into silence.
A retry is acceptable when a pass after a failure is recorded as a flake and routed to the quarantine list and its owner; what is ruled out is a retry that leaves no trace.
Confirm a claimed fix before taking a test out of quarantine, by rerunning it enough times to show the flake is gone, since a fix that was claimed has often not removed the flakiness.
A test skipped when a database, a tool, or a build is missing says so in the run output and names where it does run; one that also skips in CI never runs anywhere.
Pin a check that depends on a live upstream to a recorded fixture inside the gate and run the live version on its own cadence, because a red that turns on someone else's uptime teaches the reader to ignore red; what a scheduled run does when it fails is github.md's.
Review the quarantine list on a cadence as a standing control and not a backlog to burn down, because a quarantined test nobody reviews gets forgotten.
Anchor: none (because quarantine membership and its removal condition are editorial calls no checker can look up; the list printed by the run is the control)
Receipts: `docs/handbook/testing.md#quarantine-a-flaky-test-loudly-and-never-retry-it-into-silence`

## Delete a test with the code it covered, and prove a test redundant before removing it as a duplicate

Delete a test in the same change that removes the code it covered, because obsolete tests were most deletions in the projects studied and are the safe kind: nothing is left for them to guard.
Before removing a test as a duplicate, name the test that still covers its behavior and show that covering test fail on the defect the removed one caught, with a planted fault or a mutation, because a test judged redundant sometimes held coverage nothing else did; treat a reduction tool's output as a filter and not a verdict.
Do not shrink a suite by coverage, since reduction by coverage loses real fault detection even when the coverage loss looks small; when the goal is speed, move or remove a few long-running tests rather than many cheap ones.
Never remove one of a positive and negative control pair without the other; the controls rule above says why the pair is the unit.
Anchor: the review diff, where a deleted test sits beside the deleted code or beside the named covering test; nothing checks that a redundancy claim holds, so the planted-fault run shown in the change is the control.
Receipts: `docs/handbook/testing.md#delete-a-test-with-the-code-it-covered-and-prove-a-test-redundant-before-removing-it-as-a-duplicate`

## Fix the test smells that hide what broke, not the ones a detector counts

Fix a test that checks several behaviors at once and a test that asserts many things with no message saying which one failed, because those are the smells that cost a reader the answer to what broke, and do not read the rest as harmless.
Review a test's smells in the change that adds it, since smells usually arrive when a test is first written, tend to stay for a long time, and are rarely spotted by the developers who live with them.
Treat a smell detector's output as unreliable triage input, neither a backlog nor a severity ranking, since its vocabulary of smells drifts from what developers find costly and clearing its count can spend effort on the wrong tests.
Anchor: none (because which smell is worth fixing is an editorial call a detector's count cannot make; a red whose output names its cause is the control)
Receipts: `docs/handbook/testing.md#fix-the-test-smells-that-hide-what-broke-not-the-ones-a-detector-counts`

## Treat coverage as a search-light, never as a target

Use coverage to find code that nothing exercises, and never set it as a target, because a number set as a goal gets gamed by tests written for the number rather than for the behavior.
Read the uncovered branches rather than the summary figure, and take a coverage threshold back out of the gate once it starts producing assertion-free tests.
Read coverage on the change under review, what the diff adds that nothing runs, and remember a covered line is not a tested line, since code can be deleted with every test still passing; check a path that matters with a planted fault or a mutation, as mutation testing on the changed code in review does.
Anchor: none (because coverage here is read as a report and not gated; the control is the uncovered-branch list plus the absence of any threshold in the gate config)
Receipts: `docs/handbook/testing.md#treat-coverage-as-a-search-light-never-as-a-target`

## Mirror the module layout in the test tree, and keep each fixture beside its test

Name each test file after the module it mirrors and keep the tree flat enough to scan, because a reader who cannot find the test for a file assumes there is none and writes a second one.
Keep each fixture beside the test that consumes it, and let a test build its own throwaway workspace instead of sharing one and remove it when the test ends, so a case cannot inherit state from the case before it and runs do not pile up in the temp folder.
Share setup only where the shared values do not hide what a test depends on, because a little duplication that lets a test read whole beats a helper that hides its inputs.
Regenerate a sampled fixture from its source under a seed rather than curating it by hand, and commit a hand-authored fixture with a header saying how its cases were chosen and from what sources; the rule for making a measuring instrument reproducible lives in evals.md.
Anchor: `tests/` mirroring the checker one file per family, with the shared sandbox helper beside them and every case building its own throwaway repo.
Receipts: `docs/handbook/testing.md#mirror-the-module-layout-in-the-test-tree-and-keep-each-fixture-beside-its-test`

## Explain a test-runner config quirk in the config, with the incident that produced it

Write the reason for a non-obvious test-runner setting into the config file beside the setting, naming the failure that produced it, because an unexplained value reads as noise and the next reader deletes it.
Say what breaks without it in concrete terms, so the comment is falsifiable rather than decorative. Pinning a framework default with its reason beside it is the general rule, and it lives in engineering.md.
Anchor: `tests/check/helpers.mjs`, whose header records why the shipped checker runs as a subprocess instead of being imported, which is exactly the choice a later reader would otherwise simplify away.
Receipts: `docs/handbook/testing.md#explain-a-test-runner-config-quirk-in-the-config-with-the-incident-that-produced-it`

## Keep a demoted check running, reported, and counted

Keep a check that has been demoted inside the suite rather than deleting it, and print its false-positive tally in the run output, because a red that is usually wrong trains the reader to skip every red, the true ones included.
Count advisory results separately from failures in the run summary, so a growing advisory tier stays visible instead of quietly ignored.
When a check earns demotion, how a checker carries its own tally, and why the gate and the report must read one implementation of it are all engineering.md's; this rule is only the obligation to keep the demoted check running and counted.
Anchor: the checker's run summary counts findings and warnings separately, so its own advisory checks still print and still count without failing the run; nothing checks that an adopter's suite keeps a demoted check or prints its tally.
Receipts: `docs/handbook/testing.md#keep-a-demoted-check-running-reported-and-counted`

## Don't

- Don't hand a change back for review with no command the reviewer can run.
- Don't put a test needing a credential, a database, or a network in the pull-request gate.
- Don't leave the guard that protects the workflow as the one thing with no test.
- Don't assert against a value the test computed the way the code computes it.
- Don't reach past the entry point and call the result an integration test.
- Don't pin a test to the calls an implementation makes when the result it produces can be asserted. Don't add a test for a branch another test already takes when a case in that test would do.
- Don't call a suite of passing cases proof that a check can still fail.
- Don't accept a snapshot whose diff you have not read.
- Don't retry a flaky test where nobody sees it, and don't delete it quietly.
- Don't remove a test as redundant without naming the test that still covers it, or remove half of a control pair.
- Don't treat a smell detector's count as a backlog or a severity ranking.
- Don't set a coverage number as a target, and don't read the summary figure instead of the branches.
- Don't share one fixture workspace across cases, or leave one behind when the test ends.
- Don't leave a test-runner setting unexplained.
- Don't delete a check that has been wrong; demote it and count it.

Anchor: each prohibition is the negative of a rule above and inherits that rule's enforcement.
