---
status: accepted
date: 2026-12-29
---

# Run the repo's own checks in the deploy script

## Context and problem statement

The deploy guards asked GitHub whether CI had passed on the tip of the deploy branch. `assertCiGreen` has to guess which check runs on a commit are CI, and was patched for that repeatedly (#195, #933, #938, #1054). #1056 is open: any passing run that tests nothing, on the tip, hides a failed pull request head. What ships is built on the deploying machine or uploaded from it, so a hosted run tested another checkout than the one that ships. GitHub's own block on a red merge is not on every plan. What should a deploy trust as proof that the tree it ships passed its tests?

## Decision drivers

* A failing test stops the deploy.
* What was tested is what gets built.
* It works where GitHub offers no branch rules.
* A check cannot reach a live system through the deploy's variables.

## Considered options

* Keep patching which check runs the lookup leaves out.
* A named list of required checks.
* Read the required checks from GitHub's rules.
* Deploy from an Actions job.
* Run the checks in the deploy script.

## Decision outcome

Chosen option: "run the checks in the deploy script", because it tests the checkout the build is made from and has nothing to guess.

* `assertChecksPass` in `deploy-guards.mjs` runs the commands the deploy script names, in order, from the repo root, with no shell, and stops at the first that fails.
* The checks get an allowlist of variables, `CI=true`, and what the caller names in `passEnv`. The deploy's own variables name live systems, and some tests write to the database a variable names.
* HEAD and `git status --porcelain` must read the same before and after, because another session can move a shared checkout during the run.
* `DEPLOY_FROM=any` skips it, as it skips the other guards.
* `assertCiGreen` keeps its behaviour, is deprecated, and goes in a later release, after the adopters switch.

One run each on Node 26 in a 4-core container, on 2026-12-29, of the pull request gate's own tests, type checks and builds in the five adopters that deploy (not the secret scan or the full house check) took 21 to 79 seconds. All passed with no key and no database, and none left a changed file.

### Consequences

* Good, because a failing test stops the deploy whatever GitHub reports, on any plan.
* Good, because the guard needs no `gh` call and no lookup to keep patching.
* Bad, because there is no clean install. A stale `node_modules` can pass. A repo can list its install command first.
* Bad, because a check that only the hosted gate runs is not covered.
* Bad, because the list can drift from the gate, since nothing compares them.
* Bad, because the before and after comparison reads `git status`, so it misses a change to an ignored file, a further change to a file that was already modified or untracked, and a new file in a folder that was already untracked. `assertMainAtOrigin` first, without `allowUntracked`, leaves only the ignored files.
* Bad, because a merge that lands while the checks run is not noticed. The deploy ships the commit that was tested, which is then one behind.
* Bad, because a deploy takes longer by the length of the checks.
* Bad, because a check that loads a settings file from the checkout, or reads a credential from HOME, can still reach a live system.
* Bad, because a deploy script has to be edited to call it.

### Confirmation

`tests/module-files-deployment.test.mjs` runs the guard with real child processes: the environment, each refusal, the order, a moved HEAD, a changed tree and the override.

## Pros and cons of the options

### Keep patching the lookup

* Good, because no adopter has to change a script.
* Bad, because each new kind of check run is another hole until someone finds it, and a hosted run still tested another checkout.

### A named list of required checks

* Good, because nothing is guessed from what happens to be on the commit.
* Bad, because the same job name in another workflow can certify.
* Bad, because a new test job missing from the list is silently not required.
* Bad, because a pull request head's tree can differ from the tree that merges.

### Read the required checks from GitHub's rules

* Good, because the list has one home.
* Bad, because the rules are not readable on every plan.

### Deploy from an Actions job

* Good, because the tests and the build share one clean runner.
* Bad, because it needs deploy credentials in GitHub and account minutes.
* It remains right where a check can only run on a hosted runner.

### Run the checks in the deploy script

* Good, because the tested checkout is the one that ships, apart from the changes the comparison misses, with no network call to decide it.
* Bad, because of the gaps under Consequences.
