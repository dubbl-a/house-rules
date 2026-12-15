# Deployment

Merging and deploying are two different acts.

## Deploy manually after the merge, because a merge is not a production update

Never report a change as live until its deploy command has finished, since a merge only moves code onto the default branch. State in the repo whether a merge deploys, and name each surface where merged is not yet live with the one command that makes it live.

## Chain the deploy guards before building anything, and give them one named escape hatch

Run `scripts/house/deploy-guards.mjs` as the deploy's first step, before any build: checkout clean and level with the remote, CI green on the tip, and the tip belonging to a merged pull request. Treat an empty list of check runs as a failure, not a pass. Before deploying, ask what else has written to the shared state the build reads. Allow exactly one override, `DEPLOY_FROM=any` with an optional `DEPLOY_FROM_REASON`, used rarely and never silently.

## Migrate before deploying the code that reads the schema

Apply a schema migration before deploying the code that reads it, through the ordered ship script (`npm run ship`). Take the app-only fast path only when the diff has no migration files and no pipeline or scoring change, and take the full ordered ship when in doubt. In a scheduled run, apply migrations before the lanes that read them.

## Invoke a deploy only through its named script

Deploy only through the named deploy script (`npm run deploy`), never the platform CLI by hand, since the CLI can pick up a stray config file and ship an ungated service. Keep the whole sequence in that script, including the generators that produce what the build reads, printing each step and exiting at the first failure by name.

## Verify the deployed URL against the built file with the cache bypassed

After a deploy, grep the value out of the built file and out of a cache-busted shell fetch of the live page, not WebFetch, and require the two to agree. When pages disagree, fetch the uncached origin, and where a platform setting can override a shipped file, read the served file.

## Repoint and deploy the consumer before dropping the producer's column

Repoint the consumer at the new source and deploy it before dropping the old column, and keep the old path readable for a window after the cutover. Write down, where the producer's owner will see it, which columns consumers read today.

## Restore a backup before calling it a backup

Document the restore procedure and run it on a stated cadence, since a backup never restored is unproven. Encrypt backups at rest and prune them by count, not age.
