# GitHub, CI, and credentials

How work reaches the default branch, what CI may know, and where credentials are not.

## Gate every PR on checks that need no credential, and name what is not gated

Gate pull requests only on file-only checks that need no database, network or secret, and push stateful checks to a retro or a local pre-deploy step. Name inside the gating workflow what is deliberately not gated, and why. Run the same set locally before opening the pull request.

## Give a workflow read-only permissions and pin every action by SHA

Declare read-only `permissions:` on every workflow, grant write per job, and pin every third-party action to a full commit SHA. Never interpolate event data into a `run:` block or an agent's prompt; route it through a variable, and never check out untrusted code in a privileged trigger. Pass `--setting-sources user` to an agent step over a checkout you do not trust, since print mode runs that checkout's hooks and servers.

## Budget Actions minutes as account-wide money

Treat CI minutes as one pool shared by every repo on the account and billed per job, so run count costs like duration. Set `timeout-minutes` on every job near a small multiple of its normal run time. When a run dies at startup with no logs, read the check-run annotation for a billing failure.

## Open an issue instead of failing a scheduled run, and comment out a cron with its reason

Have a scheduled audit open or update an issue rather than fail the run, and keep a read-only data-quality report non-failing, saying so in a comment. Comment a cron out with its reason instead of deleting it. Give a local scheduled job whose silent miss would cost you a watcher outside it that checks the expected output.

## Turn on push protection, head-branch deletion, and grouped dependency updates

Turn on secret scanning push protection and automatic head-branch deletion, and group dependency updates with security updates left on. Where the plan refuses push protection, run `scripts/house/scan-dist-secrets.mjs --history --rev=HEAD` in CI and `--staged` in a pre-commit hook instead.

## Protect the default branch at the remote, and name an owner for what runs with privilege

Require a pull request and passing required checks before the default branch moves, and re-run the gate on the default branch after merging a pull request tested against an older base. When a required check becomes a matrix, give the required name to one aggregator job with `if: always()` that checks every `needs.<job>.result` is `success`. Once there is a second maintainer, require a non-author review and name code owners for workflow, release and agent config files. Require multi-factor sign-in for every account with write access, whatever the number of maintainers.

## Make the PR template force a docs-check answer

Ask every pull request for a summary, a test plan, and a binary docs check: the docs edit is in this pull request, or it says why none is needed.

## Close an issue only on purpose, and only on claims you checked

Never put a closing keyword beside an issue number you mean to keep open, since the platform closes it at merge whatever precedes it; write "does not address" instead, and check the issue's state after merging. Before closing by hand, check each claim in the closing comment against the repo. Never close issues just to lower the count.

## Ship phased work as commits on one PR

Ship a multi-phase change as commits on one pull request with one reviewer, not a pull request per step. After merging a stack's parent, confirm each child re-targeted its base.

## Stage explicit paths, never everything at once

Stage files by explicit path, never with a sweep-everything add, which picks up untracked local-only files never meant to leave the machine.

## Classify a merged branch by its PR state, not by merge detection

Decide whether a branch merged by asking the platform for its pull request's state, since merge detection fails under squash merging, and check that state before retrying a merge that looks failed. When a remote-branch delete is refused, hand the user the exact command rather than retrying it another way.

## Never delete the branch from the worktree being merged

Never pass a delete-branch flag from the checkout that has the branch open. Run `scripts/house/cleanup-worktree.sh` from the main checkout after the merge, or remove the worktree, then the local branch, then the remote.

## Keep credentials out of the repo, the commit, and the chat

Keep env files, account ids and API keys out of the repo, and set every secret through the platform's secret command or an env-file flag at run time, never a committed file. Run a credentialed diagnostic as a workflow step with no agent in it, so the token never enters an agent session.

## Scan the built output after scrubbing the build, and plant a canary to prove the scanner fires

Scrub the build environment and hide the secrets file during the build, then scan the built output and fail on an embedded credential or personal data. Plant fake credentials before the CI build and run `scripts/house/scan-dist-secrets.mjs --self-test` after it, so a scrub regression fails the pull request.

## Give a restricted key exactly one writable scope

Give a key one writable scope and read-only access elsewhere, and confirm its reach with a live probe of every resource, since the vendor dashboard can disagree with reality.

## Treat a preview URL as production for exposure

Cover every route on preview hosts with the auth policy, record any bypass as a decision, and send an unauthenticated request to each route after any auth or routing change.

## Label a non-secret as a non-secret

Say beside a deliberately public value, such as in `.env.example`, that it is public and why.

## Ship the community files the platform looks for, and keep issue intake as forms

Ship a code of conduct, a security policy naming a private reporting route and response time, and a contributing guide. Take issues through YAML forms with blank issues disabled.

## Enforce the branch policy where git resolves the ref, and let the text scan catch only the ways to disable it

Enforce the protected-branch policy in `.githooks/pre-commit` and `.githooks/pre-push`, armed by `core.hooksPath`, reading the policy from `HEAD:house.json`, never the working tree. Keep the pre-tool hook to checking the floor is intact and refusing the ways to disable it (`--no-verify`, `core.hooksPath` edits and the like), never inferring a branch from command text. Check whether the floor is armed with `house doctor`, or `node .house/check.mjs --floor-status` where `house` is not available.
