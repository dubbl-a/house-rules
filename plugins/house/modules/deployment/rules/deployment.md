<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/deployment.md`. -->
# Deployment

## Deploy manually after the merge, because a merge is not a production update

Never report a change, a data refresh included, as live until the deploy command has finished.
State in the repo whether a merge deploys, and name every surface where merged is not yet live: the site, a vendor-hosted email template, a generated asset, each with the one command that makes it live.
<!-- Anchor: none (because nothing can observe that a merge was meant to ship; the named deploy script is the only path to production, and the docs must say so). -->

## Chain the deploy guards before building anything, and give them one named escape hatch

First in the deploy script, before the build, call `assertMainAtOrigin`, `assertPrProvenance` and then `assertChecksPass` from `scripts/house/deploy-guards.mjs`, each with the script's name: they require a clean checkout level with the remote, that tip merged into the deploy branch by pull request, and the repo's checks passing here. Provenance passes over commits touching only `carveOuts` paths. That file is a library; run as a command it checks nothing.
Give `assertChecksPass` the pull request gate's checks, adding any the gate gains: a hosted run tested another checkout than this one. Leave out steps that prepare or clean up its runner, such as writing or deleting a settings file: here they overwrite and delete the real, git-ignored one, unnoticed. The guard withholds the deploy's variables, but a test loading a settings file from the checkout can still reach a live system.
It installs nothing, so run `npm ci` first: a stale `node_modules` can pass. It withholds proxy variables, so a cloud-session check that downloads through one fails until `passEnv` names it, credential in it included.
Data a retro covers can ship broken: where a deploy publishes it, run the repo's retro script after the checks, over only the published domains (an unrelated failure would block), in a second `assertChecksPass` call whose `passEnv` names only the database variable, because `passEnv` reaches every command in a call.
Before merging the secret scan's `--history` wiring, try it with `--vars-file=<main checkout>/.dev.vars`: the deploy reads it and can refuse what CI and a worktree pass.
Ask what else wrote to the shared state the build reads, because a deploy publishes it as is.
Give the chain one escape hatch, `DEPLOY_FROM=any`, described at every call site as rare and deliberate, with an optional reason in `DEPLOY_FROM_REASON`.
<!-- Anchor: `scripts/house/deploy-guards.mjs`. -->

## Migrate before deploying the code that reads the schema

Keep one ordered ship script that runs the migration step before the deploy step and exits at the first failure by name.
Write the test for the app-only fast path rather than leaving it to judgment: no migration files in the diff, no pipeline or scoring change, and when any doubt remains take the full ordered ship. In a scheduled run, let a lane that does not depend on a failed lane still run.
<!-- Anchor: that ship script. -->

## Invoke a deploy only through its named script

Put the whole sequence in one script, print each step as it runs, and exit at the first failure naming the step.
Never call the platform CLI by hand: a stray config file at the repo root can shadow the real one and ship an ungated service.
Enforced by the committed Claude Code settings permissions, which deny the raw platform CLI, including its `npx` form, and add no allow rule for the named deploy script (`npm run deploy`), since an allow would skip auto mode's review of a production deploy. A `bash -c` wrapper or an absolute path gets past that deny, so the script's own guards remain the real gate.
Put the generators that produce what the build reads inside that script.
Name that script as the canonical runbook and have other procedures point at it instead of inventing their own step list.
<!-- Anchor: those settings, and the script's own guards. -->

## Verify the deployed URL against the built file with the cache bypassed

Grep the value out of the built file and out of a cache-busted fetch of the live page and require the two to agree. Write the fetch and diff commands inline in the runbook as a shell fetch, since WebFetch caches each response and hands back a model's extraction rather than the served bytes.
A query-string buster is not always enough, so when pages disagree with each other, fetch the origin that has no cache in front of it.
Where a platform setting can override a file the repo ships, read the served file first.
List in the runbook the success markers a run must print, and before shipping, grep the built output for what must not ship and require that to come back empty.
Never hardcode a staging or preview URL in a canonical tag or a meta tag, and grep the built file for the preview host as part of this check. The full rule on reading config from the environment is in engineering.md, if enabled.
<!-- Anchor: none (because the URLs worth smoke-testing change with each release). -->

## Repoint and deploy the consumer before dropping the producer's column

Drop the old column only once the repointed consumer is deployed, because a consumer change merged but not yet shipped still reads it.
Keep the old path readable for a window after the cutover, so you can back out.
Keep a contract file, where the producer's owner will read it, that lists every published column and separates what a consumer reads today, which is frozen, from additive slack you may still change freely. Require a drop migration to cite it.
<!-- Anchor: none (because only the consumer knows what it reads). -->

## Restore a backup before calling it a backup

Document the restore procedure and its cadence. Keep a restore test that runs at setup and on that cadence and records the last passing restore.
Encrypt the backup at rest and prune by count on the client, so a stretch offline expires nothing.
<!-- Anchor: that restore test. -->
