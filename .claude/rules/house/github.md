---
paths:
  - ".github/**"
  - ".githooks/**"
  - ".env.example"
---
<!-- house-managed v0.36.2 module=github source=modules/github/rules/github.md body-sha256=adc4556eef2d1b1a9b1f1cd8531c11e9576169aeb8d7513707c0c7c62e3d558f DO NOT EDIT: propose upstream (dubbl-a/house-rules), or copy your edit out and house render --apply --force-managed <path> -->
<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/github.md`. -->

# GitHub, CI, and credentials

## Gate every PR on checks that need no credential, and name what is not gated

Gate on file-only checks that need no database, network, or secret. Push stateful checks to a retro or a local pre-deploy step.
Where no workflow gates pull requests yet, start from the `.github/workflows/pr-checks.yml` scaffold `house render --apply` offers once (`--scaffold` offers it again).
Name what is deliberately not gated, and why, inside the workflow that gates. An agent review, hosted or local, blocks nothing: name it a gap, not a gate.
Run the same set locally before opening the PR, and fail loudly on a missing secret before any lane starts.
<!-- Anchor: `.github/workflows/pr-checks.yml`; `node .house/check.mjs --only=workflows` warns (`pr-credential`) when a pull-request workflow reads a secret other than `GITHUB_TOKEN` or grants a write permission. -->

## Give a workflow read-only permissions and pin every action by SHA

Declare read-only `permissions:` on every workflow and grant write per job. Write the reason beside the block.
Pin every third-party action to a full-length commit SHA.
Never interpolate event data into a `run:` block or an agent's prompt input; route it through a variable. Never check out untrusted code, or expose a secret to it, in a privileged trigger.
Pass `--setting-sources user`, or `--bare` where an API key authenticates the step, to any agent step whose checkout you do not trust, since the step runs that checkout's committed hooks, env block and MCP servers.
Hold a workflow the agent platform's setup installs to the same permissions and pins. Its shared app's permissions cannot be narrowed, so where only the action needs an app, use a custom one.
<!-- Anchor: `node .house/check.mjs --only=workflows` fails on a `uses:` not pinned by SHA, a workflow with no top-level `permissions:`, event data in a `run:` block or an agent's prompt input, and a `pull_request_target` checkout of the pull request head. -->

## Budget Actions minutes as account-wide money

Treat CI minutes as one pool shared by every repo on the account, billed per job with a per-job minimum, so run count costs like duration.
Pause an expensive cron by hand, then ship a one-shot job to re-enable it, since a token cannot re-enable another repo's workflow.
Read the check-run annotation when a run dies at startup: a billing failure carries no logs.
Set `timeout-minutes` on every job near a small multiple of its normal run time. In an agent workflow it is the only wall-clock stop, and there is no turn or spend cap unless `claude_args` pass `--max-turns` or `--max-budget-usd`.
Set `actionsBudgetMinutes` to null on a public repo. On a private one, going over it only warns; the platform's spending budget is the hard stop.
<!-- Anchor: `node .house/check.mjs --only=minutes` warns, never fails, when its estimate of scheduled runs is over `actionsBudgetMinutes`. -->

## Open an issue instead of failing a scheduled run, and comment out a cron with its reason

Have a scheduled audit open or update an issue rather than turn the run red.
A scheduled agent run writes only to its run log unless its prompt directs it to post and its `--allowedTools` names the issue command. Grant that on the command line, since the run ignores the committed allow rules in a folder never trusted, and put the whole list in one quoted value.
Keep a read-only data-quality report non-failing on purpose, and say so in a comment.
Comment a cron out with its reason instead of deleting it. Before acting on a stale issue, verify its premise against current code and live data.
Where a silent miss of a local scheduled job (launchd, cron) would cost you, give it a watcher outside itself: a missed-run check that reads the expected output or the scheduler's last exit status.
<!-- Anchor: none (because a failure policy is a per-workflow choice). -->

## Turn on push protection, head-branch deletion, and grouped dependency updates

Turn on secret scanning push protection and automatic head-branch deletion, and group dependency updates, with a cooldown and with security updates left on.
Where the plan refuses push protection, scan content instead with the house scanner: `scripts/house/scan-dist-secrets.mjs --history --rev=HEAD` in CI over the full history the checked-out commit carries (a branch never opened as a PR is not scanned there) plus `--staged` in a pre-commit hook.
The hook is the `25-secret-content` scaffold and the CI step is the `secret-scan` job in the pr-checks template. Both are written only where absent, so add the job by hand to an existing `pr-checks.yml`; nothing checks that it was added.
In these two modes the scanner catches only named key formats (AWS, GitHub, Slack, Stripe, Google, Anthropic, OpenAI, a PEM header, a Postgres address with its password) and, in the hook, the values in `.dev.vars`. It skips binary blobs and blobs over 2 MiB.
<!-- Anchor: the rendered `.github/dependabot.yml` carries the grouping and a cooldown, and `node .house/check.mjs --only=workflows` warns on an update entry with no cooldown; the other two are repository settings, confirmed at adoption. -->

## Protect the default branch at the remote, and name an owner for what runs with privilege

Require a pull request and passing required checks before the default branch moves, since the local hook floor binds only a machine that armed it.
When a required check's job becomes a matrix, give the required name to one aggregator job with `if: always()` that tests every `needs.<job>.result` equals `success`, routed through `env:`, and set `fail-fast: false` on the matrix. Each leg reports under its own name, and a plain `needs: [matrix]` job is skipped when a leg fails, which GitHub reports as success.
After merging a PR whose checks ran against an older base, re-run the gate on the merged default branch, or require branches to be up to date.
Once the repo has a second maintainer, require a review from someone other than the author and name code owners for workflow, release, and agent config files; in a solo repo the required checks are the gate, and a waiver records why there is no code-owners file.
Turn on multi-factor sign-in for every account with write access, enforced by the organization where there is one, and give each collaborator the least role that works.
<!-- Anchor: `node .house/check.mjs --only=workflows` warns when no code-owners file covers the workflow directory (a solo repo records why as a waiver); the branch rule, the required checks and the sign-in requirement are settings, confirmed at adoption. -->

## Make the PR template force a docs-check answer

Ask every PR for a summary, a test plan, and a binary docs check: either the docs edit is in this PR, or the PR says why none is needed.
<!-- Anchor: the rendered `.github/PULL_REQUEST_TEMPLATE.md`. -->

## Close an issue only on purpose, and only on claims you checked

Never put a closing keyword beside an issue number you mean to keep open: the platform closes it at merge whatever words sit in front. Write "does not address" instead, and check the issue's state after merging any PR that mentions one.
In a repo that tracks work in Linear, put the Linear ID in the PR title, with a closing word only when the PR finishes the issue and `Part of` plus the ID otherwise; a phased PR carries no closing word.
In a public repo, first have the person check that Linear's **Public repositories** switch under **Comments in GitHub** is off, since linking can publish the issue's text.
Before closing by hand, check each claim in the closing comment against the repo: the doc that records it, the commit that shipped it.
Cut an issue list by finishing work, narrowing scope with a stated reason, or merging duplicates, never by closing to lower the count; a defect against the repo's own rules stays open.
<!-- Anchor: none (because no check can tell whether a closing comment's claims are true). -->

## Ship phased work as commits on one PR

Ship a multi-phase change as commits on one PR with one reviewer. A fan-out command such as /batch opens a PR per unit, so keep it for mechanical changes and say which shape phased work takes before launching one or a background session.
After merging a stack's parent, confirm each child re-targeted its base, and fix forward from the leaf if a merge landed on a feature branch instead.
<!-- Anchor: none (because PR granularity is a judgment call). -->

## Stage explicit paths, never everything at once

Stage by path, since staging everything sweeps in untracked local-only files never meant to leave the machine. A permission rule that allows staging broadly allows the sweep too.
<!-- Anchor: the `pre-commit` template refuses a staged secret; it does not catch a local-only file that holds no secret. -->

## Classify a merged branch by its PR state, and never delete it from its own worktree

Ask the platform whether the branch's PR merged: merge-detection flags lie under squash merging, and refusal to delete isn't evidence deleting is unsafe.
Cross-check a branch's unique commits by squash-title references on the protected branch.
Read a closed-but-unmerged PR's closing comment before calling the branch dead or salvageable. When a merge looks failed locally, verify the PR state before retrying.
When an agent-side remote-branch delete is refused, as it always is in a cloud session, hand the user the exact command instead of retrying it another way, and rely on automatic head-branch deletion to stop merged branches accumulating.
When merging, don't pass a delete-branch flag from the checkout with the branch open.
After the PR merges, run `scripts/house/cleanup-worktree.sh <worktree-path>` from the main checkout. By hand, remove the worktree first, then the local branch, then the remote through the API.
<!-- Anchor: `scripts/house/cleanup-worktree.sh`, which classifies from PR state before deleting anything. -->

## Keep credentials out of the repo, the commit, and the chat

Keep env files, account ids, and API keys out of the repo, and set every secret through the platform's secret command, not a config file.
Load a vendor key from an env-file flag at run time.
Run a credentialed diagnostic as a workflow step with no agent in it, so the token never enters an agent session. In a cloud session, hold a token as a network secret, not an environment variable, where the proxy can attach it.
A session can read credential files and its subprocesses inherit its environment until you configure what narrows that: Read deny rules (which a script opening the file still passes), the sandbox's credential deny or mask, and the subprocess scrub variable. Keep the denies even where the sandbox is on.
<!-- Anchor: push protection at the remote, backstopped by the `pre-commit` template's staged-secret refusal. -->

## Scan the built output after scrubbing the build, and plant a canary to prove the scanner fires

Scrub the build environment and hide the secrets file from disk during the build, since an adapter can read that file directly. A session-run build needs this too; the sandbox's credential deny or mask, once enabled, scrubs the environment for the commands it wraps.
Scan the built output anyway, and fail the build on an embedded credential or personal data.
In CI, before the build, write obviously fake credentials of at least 8 characters, under the names the build reads, to its secrets file, and export the same values to the build step. After it, with that file back in place, run `node scripts/house/scan-dist-secrets.mjs` (`--vars-file=` where that file is not `.dev.vars`, `--dist-dir=` where the output is not `dist`), then remove them, so a scrub regression fails the PR. This mode finds the values in that file, `--patterns` entries, Postgres and Anthropic prefixes, and the named formats above, a private key only with key material after its header. Waive a key that is public on purpose in `.house/secret-allow`. Run it with `--self-test` as a CI step too.
<!-- Anchor: that scan and that self-test. -->

## Give a restricted key exactly one writable scope

Give the key read-only access everywhere else.
Read the scopes off the vendor dashboard the day you issue the key, and cross-check with a live probe test that calls every resource the key can reach and asserts each write outside the one scope fails, using only writes that would change nothing if they went through.
<!-- Anchor: that probe test. -->

## Treat a preview URL as production for exposure

Cover every route of a preview URL with the auth policy, and write down any bypass as a decision.
Send an unauthenticated request to each route after any auth or routing change. Enforced by the deploy script's post-deploy step, sending an unauthenticated request to every route on production and preview hosts.
<!-- Anchor: that post-deploy step. -->

## Label a non-secret as a non-secret

Say beside a deliberately public value, such as one in `.env.example`, that it is public and why it is safe to commit.
<!-- Anchor: `.env.example`, where each public value carries the reason it is safe to commit. -->

## Ship the community files the platform looks for, and keep issue intake as forms

Ship a code of conduct, a security policy naming a private reporting route and a response time, and a contributing guide.
Take issue intake through YAML forms with blank issues disabled.
<!-- Anchor: `node .house/check.mjs --only=workflows` warns when no security policy sits at the root, in `.github/`, or in `docs/`; confirm the rest of the community profile at adoption. -->

## Enforce the branch policy where git resolves the ref, and let the text scan catch only the ways to disable it

Enforce a protected-branch policy inside `.githooks/pre-commit` and `.githooks/pre-push` (the floor), not by reading a command's text.
Arm the floor with `core.hooksPath`, set by `house render --apply` and every session start.
Read the policy from `HEAD:house.json`, never the working tree, so a flipped `branchPolicy` counts only once landed.
Keep the PreToolUse hook's job to verifying the floor is intact and refusing its disable/bypass list (`--no-verify`, `core.hooksPath` or `include.path` outside a known read, `GIT_CONFIG_*`, `git replace`, `send-pack`, a `GIT_DIR`-named repo), never inferring a branch or tree from text where the floor is armed.
Read `house doctor` for whether the floor is armed here, or `node .house/check.mjs --floor-status` where `house` is not on PATH (a cloud session, say).
A single-repo cloud session arms the floor through the `SessionStart` entry render writes into the committed `.claude/settings.json` (`cloudArming: false` removes it). In an Anthropic-hosted cloud environment a project thread or a multi-repo session applies no repo hooks, so there the remote branch rule above is the only guard unless the claude.ai account added the plugin.
<!-- Anchor: `.githooks/pre-commit` and `.githooks/pre-push`, the floor. -->
