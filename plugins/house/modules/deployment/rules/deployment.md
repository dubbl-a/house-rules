<!-- Source vendored by /house-rules:sync -->
# Deployment

Background and evidence: the same heading in the house-rules package's `docs/handbook/deployment.md`.

## Deploy manually after the merge, because a merge is not a production update

Never report a change, a data refresh included, as live until the deploy command has finished.
State in the repo whether a merge deploys, and name every surface where merged is not yet live: the site, a vendor-hosted email template, a generated asset, each with the one command that makes it live.
Anchor: none (because nothing can observe that a merge was meant to ship; the named deploy script is the only path to production, and the docs must say so).

## Chain the deploy guards before building anything, and give them one named escape hatch

Run every guard before the build starts, so a refusal costs seconds: checkout clean and level with the remote, CI green on the tip, and the tip commit belonging to a merged pull request unless the remote requires a pull request on the default branch, in which case the platform already enforces that and the guard says it skipped the check.
Run the pull request check whenever the remote does not plainly require a pull request: protection that only requires status checks, or a ruleset that only blocks deletion or force-push, still allows a direct push, and a failed query proves nothing.
Unchecked is not passing, so a tip with no check runs fails closed, unless the merged pull request whose merge commit is the tip had at least one check run on its head, all passing, on a tree equal to the tip's; otherwise refuse and say which condition failed.
Ask what else has written to the shared state the build reads, because a deploy publishes that store as it is now, not as the merged pull requests imply.
Give the chain exactly one escape hatch, set through a named environment variable and described at every call site as rare and deliberate; it prints its reason when one is given and a plain notice when not.
Anchor: `scripts/house/deploy-guards.mjs`, called as the deploy script's first step; the one escape is the `DEPLOY_FROM=any` environment variable, with `DEPLOY_FROM_REASON` optional.

## Migrate before deploying the code that reads the schema

Land the schema change first, because code deployed ahead of it reads tables and columns that do not exist yet.
Write the test for the app-only fast path rather than leaving it to judgment: no migration files in the diff, no pipeline or scoring change, and when any doubt remains take the full ordered ship. In a scheduled run, let a lane that does not depend on a failed lane still run.
Anchor: the repo's ordered ship script, which runs the migration step before the deploy step and exits at the first failure by name.

## Invoke a deploy only through its named script

Put the whole sequence in one script, print each step as it runs, and exit at the first failure naming the step.
Never call the platform CLI by hand: it walks up the directory tree looking for config, so a stray file at the repo root can shadow the real one and ship an ungated service.
Put the generators that produce what the build reads inside that script, because the build ships whatever the table already holds.
Name that script as the canonical runbook and have other procedures point at it instead of inventing their own step list.
Anchor: the committed Claude Code settings permissions, which deny the raw platform CLI, including its `npx` form, and add no allow rule for the named deploy script (`npm run deploy`), since an allow would skip auto mode's review of a production deploy; a `bash -c` wrapper or an absolute path gets past that deny, so the script's own guards remain the real gate.

## Verify the deployed URL against the built file with the cache bypassed

Grep the value out of the built file and out of a cache-busted fetch of the live page and require the two to agree, because one live fetch cannot tell a wrong build from an undeployed one or a stale read.
A query-string buster is not always enough, so when pages disagree with each other, fetch the origin that has no cache in front of it.
Where a platform setting can override a file the repo ships, read the served file first, since the committed one looks correct either way.
Enumerate the success markers a run must print and require the pre-flight grep to come back empty.
Anchor: none (because the URLs worth smoke-testing change with each release; write the fetch and diff commands inline in the runbook as a shell fetch, since WebFetch caches each response and hands back a model's extraction rather than the served bytes, and list the markers the run must print).

## Repoint and deploy the consumer before dropping the producer's column

Repoint the consumer at the new source, deploy that consumer, and only then drop the old column, because a consumer change merged but not yet shipped still reads the old column.
Keep the old path readable for a window after the cutover, so you can back out.
Separate what a consumer reads today, which is frozen, from additive slack you may still change freely, and write that split down where the producer's owner will read it.
Anchor: none (because only the consumer knows what it reads; keep a contract file listing every published column and require a drop migration to cite it).

## Restore a backup before calling it a backup

Document the restore procedure and run it on a stated cadence, not for the first time during an incident.
Encrypt the backup at rest and prune by count on the client, so a stretch offline expires nothing.
Anchor: the repo's own restore test, run at setup and on the cadence the backup doc states, which records the last passing restore.

## Don't

Don't hardcode a staging or preview URL in a canonical tag or a meta tag; the full rule on reading config from the environment lives in engineering.md.

Anchor: a grep of the built file for the preview host, run with the deployed-URL check above.
