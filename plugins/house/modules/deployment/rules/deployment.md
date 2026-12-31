<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/deployment.md`. -->
# Deployment

## Deploy manually after the merge, because a merge is not a production update

Never report a change, a data refresh included, as live until the deploy command has finished.
State in the repo whether a merge deploys, and name every surface where merged is not yet live: the site, a vendor-hosted email template, a generated asset, each with the one command that makes it live.
<!-- Anchor: none (because nothing can observe that a merge was meant to ship; the named deploy script is the only path to production, and the docs must say so). -->

## Chain the deploy guards before building anything, and give them one named escape hatch

As the deploy script's first step, before the build starts, call `assertMainAtOrigin`, `assertPrProvenance` and then `assertChecksPass` from `scripts/house/deploy-guards.mjs`, each with the script's name: checkout clean and level with the remote, the tip commit belonging to a pull request merged into the deploy branch, and the repo's own checks passing on this checkout. The guards ask the remote for the tip and refuse when they cannot reach it. That file is a library; run as a command it checks nothing and exits 0.
Give `assertChecksPass` the pull request gate's checks, and add to the list when the gate gains one: what ships is this checkout, while a green hosted run tested another one. Leave out the gate's steps that prepare or clean up its runner, such as writing or deleting a settings file: here they would overwrite and delete the real one, which git usually ignores, so the guard would not notice. It withholds the deploy's own variables, so a test cannot reach a live system through them; a test that loads a settings file from the checkout still can.
It installs nothing, so run the clean install (`npm ci`) before it: a stale `node_modules` can pass the checks and ship. It withholds proxy variables too, so where the network is reached only through a proxy, as in a cloud session, a check that downloads something fails until `passEnv` names them, which also hands the checks any credential the proxy address carries.
Ask what else has written to the shared state the build reads, because a deploy publishes that store as it is now.
Give the chain exactly one escape hatch, the `DEPLOY_FROM=any` environment variable, described at every call site as rare and deliberate. It prints its reason when `DEPLOY_FROM_REASON` gives one and a plain notice when not.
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
Never hardcode a staging or preview URL in a canonical tag or a meta tag, and grep the built file for the preview host as part of this check. The full rule on reading config from the environment lives in engineering.md.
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
