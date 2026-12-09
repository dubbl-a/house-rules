---
paths:
  - ".github/**"
  - ".githooks/**"
  - ".env.example"
---
<!-- house-managed v0.25.6 module=github source=modules/github/rules/github.md body-sha256=18864f41ca6f17e6bc65baed0ef4d8c205706ab99474c621b688adbc517433c1 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->

# GitHub, CI, and credentials

How work reaches the default branch, what CI may know, and where credentials are not.
Each rule names what enforces it, or says plainly that nothing does.

## Gate every PR on checks that need no credential, and name what is not gated

Gate on file-only checks, so the gate runs with no database, network, or secret to leak. Push stateful checks to a retro or a local pre-deploy step.
Name what is deliberately not gated, and why, inside the workflow that gates: an unstated gap reads as coverage.
Run the same set locally before opening the PR, and fail loudly on a missing secret before any lane starts.
Anchor: `.github/workflows/pr-checks.yml`, a scaffold with a wall-time target, concurrency, and a header naming what is not gated, which `house render --apply` writes only where it is absent, and either not offered before or run with --scaffold; `node .house/check.mjs --only=workflows` then reports what it reads there, failing on unpinned actions or missing permissions and warning (`pr-credential`) when a pull-request workflow reads a secret other than `GITHUB_TOKEN` or grants a write permission, and `npm run check:house` runs its checker step locally. A hosted agent review posts a neutral, non-blocking check, and `/code-review`, local or ultra, posts only comments: name each a gap, not a gate.
Receipts: `docs/handbook/github.md#gate-every-pr-on-checks-that-need-no-credential-and-name-what-is-not-gated`

## Give a workflow read-only permissions and pin every action by SHA

Declare read-only `permissions:` on every workflow and grant write per job, since repo write access can read every configured secret. Write the reason beside the block.
Pin every third-party action to a full-length commit SHA, the only reference a tag cannot fake.
Never interpolate event data into a `run:` block or an agent's prompt input; route it through a variable, and never check out untrusted code, or expose a secret to it, in a privileged trigger.
An agent step over a checkout runs that checkout's code too, since a print-mode run skips the trust dialog and still runs the committed hooks, env block and MCP servers, so pass `--setting-sources user`, or `--bare` where an API key authenticates the step, to any agent step whose checkout you do not trust.
Anchor: `node .house/check.mjs --only=workflows` fails on a `uses:` not pinned by SHA, a workflow with no top-level `permissions:`, event data in a `run:` block or an agent's prompt input, and a `pull_request_target` checkout of the pull request head; the rendered `.github/workflows/pr-checks.yml` ships the read-only default and SHA pins to copy. A workflow the agent platform's setup installs counts too: same permissions, same pins, though its documented workflows pin the action by version tag; its shared app takes a permission set GitHub will not let you narrow, so where only the action needs an app, a custom one is the least-privilege route.
Receipts: `docs/handbook/github.md#give-a-workflow-read-only-permissions-and-pin-every-action-by-sha`

## Budget Actions minutes as account-wide money

Treat CI minutes as one pool shared by every repo on the account, billed per job with a per-job minimum, so run count costs like duration.
Pause an expensive cron by hand, then ship a one-shot job to re-enable it, since a token cannot re-enable another repo's workflow.
Read the check-run annotation when a run dies at startup: a billing failure carries no logs and looks nothing like code failure.
Set `timeout-minutes` on every job near a small multiple of its normal run time, so a hung job costs minutes rather than GitHub's 360-minute default against the shared pool; `plugins/house/templates/pr-checks.yml` sets 5.
Set the slot to null on a public repo, since its minutes are unmetered, and let the check say so instead of estimating against a stale budget.
Anchor: `node .house/check.mjs --only=minutes` estimates scheduled runs against `actionsBudgetMinutes`, a default when unset, and warns, never fails, when the estimate runs over; the platform's spending budget is the hard stop. An agent workflow sets no turn or spend cap unless its `claude_args` pass `--max-turns` or `--max-budget-usd`, neither of which bounds wall time, and a print-mode run waits on background work after its last turn, so the job's `timeout-minutes` is the wall-clock stop; its minutes draw from the same pool.
Receipts: `docs/handbook/github.md#budget-actions-minutes-as-account-wide-money`

## Open an issue instead of failing a scheduled run, and comment out a cron with its reason

Have a scheduled audit open or update an issue rather than turn the run red, since a recurring red X trains you to ignore it.
Keep a read-only data-quality report non-failing on purpose, and say so in a comment, so a finding never reads as a broken build.
Comment a cron out with its reason instead of deleting it, so restoring the cadence is two lines. Verify a stale issue's premise against current code and live data first.
A local scheduled job (launchd, cron) cannot report its own failure to start, so where a silent miss would cost you, give it a watcher outside itself: a missed-run check that reads the expected output or the scheduler's last exit status.
Anchor: none (because a failure policy is a per-workflow editorial choice no checker can read). A scheduled agent run writes only to its run log unless its prompt directs it to post and its `--allowedTools` names the issue command, with the whole list in one quoted value (from Claude Code 2.1.333 some lists given as several values stop the launch), since a print-mode run denies any call that needs approval and ignores the committed allow rules in a folder never trusted, so grant it on the command line before counting on the issue.
Receipts: `docs/handbook/github.md#open-an-issue-instead-of-failing-a-scheduled-run-and-comment-out-a-cron-with-its-reason`

## Turn on push protection, head-branch deletion, and grouped dependency updates

Turn on secret scanning push protection and automatic head-branch deletion, and group dependency updates with security updates left on, so a credential is blocked before history and grouping cuts volume without muting what matters.
Where the plan refuses push protection, scan content instead with the house scanner: `scripts/house/scan-dist-secrets.mjs --history --rev=HEAD` in CI over the full history the checked-out commit carries (a branch never opened as a PR is not scanned there) plus `--staged` in a pre-commit hook, since the path-only backstop lets a pasted key reach history. It catches eight named key formats (AWS, GitHub, Slack, Stripe, Google, Anthropic, OpenAI, a PEM header) in CI and in the hook, and the values in `.dev.vars` in the hook only, since CI has no such file. A key format outside that list gets through, which a broad scanner would catch, and it skips binary blobs and blobs over 2 MiB.
Anchor: the rendered `.github/dependabot.yml` carries the grouping and a cooldown, and `node .house/check.mjs --only=workflows` warns on an update entry with no cooldown; the other two are repository settings, confirmed at adoption. The content-scanning fallback is the `25-secret-content` scaffold and a `secret-scan` job in the pr-checks template, both written only where absent, so an adopter's existing `pr-checks.yml` takes the job by hand, and nothing checks that it was added.
Receipts: `docs/handbook/github.md#turn-on-push-protection-head-branch-deletion-and-grouped-dependency-updates`

## Protect the default branch at the remote, and name an owner for what runs with privilege

Require a pull request and passing required checks before the default branch moves, since the local hook floor binds only a machine that armed it, auto mode allows a push to the default branch by default, and a cloud run's `claude/` branch prefix is a default, not a restriction.
When a required check's job becomes a matrix, each leg reports under its own name and the required name never reports, and a plain `needs: [matrix]` job is skipped when a leg fails, which GitHub reports as success; so give the required name to one aggregator job with `if: always()` that tests every `needs.<job>.result` equals `success`, routed through `env:`, and set `fail-fast: false` on the matrix.
After merging a PR whose checks ran against an older base, re-run the gate on the merged default branch, or require branches to be up to date, since two PRs that each pass can together break it.
Once the repo has a second maintainer, require a review from someone other than the author and name code owners for workflow, release, and agent config files, so a change to what runs with privilege reaches a named reviewer; a solo repo has nobody to route to, and its required checks are the gate.
Turn on multi-factor sign-in for every account with write access, enforced by the organization where there is one, and give each collaborator the least role that works.
Anchor: where there is a second maintainer, a code-owners file covering the workflow directory is the part a repo file carries, and `node .house/check.mjs --only=workflows` warns when none covers it (a solo repo records why as a waiver); the branch rule and the required checks are repository settings and the sign-in requirement an organization or account one, each confirmed at adoption like push protection.
Receipts: `docs/handbook/github.md#protect-the-default-branch-at-the-remote-and-name-an-owner-for-what-runs-with-privilege`

## Make the PR template force a docs-check answer

Ask every PR for a summary, a test plan, and a binary docs check: either the docs edit is in this PR, or the PR says why none is needed.
Anchor: the rendered `.github/PULL_REQUEST_TEMPLATE.md`. A hosted review flags stale docs only as a non-blocking nit where it runs, so the template makes the answer mandatory.
Receipts: `docs/handbook/github.md#make-the-pr-template-force-a-docs-check-answer`

## Close an issue only on purpose, and only on claims you checked

A closed issue reads as done to every later reader, so an accidental close or a closing comment the repo does not bear out hides open work.
Never put a closing keyword beside an issue number you mean to keep open: the platform closes it at merge whatever words sit in front, since negation is never parsed. Write "does not address" instead, and check the issue's state after merging any PR that mentions one.
In a repo that tracks work in Linear, put the Linear ID in the PR title, with a closing word only when the PR finishes the issue and `Part of` plus the ID otherwise; a phased PR carries no closing word.
Before closing by hand, check each claim in the closing comment against the repo: the doc that records it, the commit that shipped it.
Cut an issue list by finishing work, narrowing scope with a stated reason, or merging duplicates, never by closing to lower the count; a defect against the repo's own rules stays open.
Anchor: none (because the platform parses the body at merge time, and no check can tell whether a closing comment's claims are true).
Receipts: `docs/handbook/github.md#close-an-issue-only-on-purpose-and-only-on-claims-you-checked`

## Ship phased work as commits on one PR

Ship a multi-phase change as commits on one PR with one reviewer, since a PR per step buys review nobody performs.
After merging a stack's parent, confirm each child re-targeted its base, and fix forward from the leaf if a merge landed on a feature branch instead.
Anchor: none (because PR granularity is a judgment call; base-retarget confirmation is a look at the open PR list). A fan-out command such as /batch opens a PR per unit, each from its own worktree, so keep it for mechanical changes and say which shape phased work takes before launching one or a background session.
Receipts: `docs/handbook/github.md#ship-phased-work-as-commits-on-one-pr`

## Stage explicit paths, never everything at once

Stage by path, since staging everything sweeps in untracked local-only files never meant to leave the machine.
Anchor: the `pre-commit` template refuses a staged secret, and auto mode's classifier blocks a secret-bearing commit by default; both backstop a wide add without licensing one, and neither catches a local-only file that holds no secret. A deny or ask rule on the sweep forms stops the invocation Claude usually writes in every mode, though the harness documents text-matched rules as no boundary; a staging-broad permission rule allows sweep-everything too, so the prompt filters nothing.
Receipts: `docs/handbook/github.md#stage-explicit-paths-never-everything-at-once`

## Classify a merged branch by its PR state, not by merge detection

Ask the platform whether the branch's PR merged: merge-detection flags lie under squash merging, and refusal to delete isn't evidence deleting is unsafe.
Cross-check a branch's unique commits by squash-title references on the protected branch.
Read a closed-but-unmerged PR's closing comment before calling the branch dead or salvageable. When a merge looks failed locally, verify the PR state before retrying, since it may have landed.
Expect an agent-side remote-branch delete to be refused, by auto mode's classifier and, in a cloud session, always by the GitHub proxy, a bulk one above all; hand the user the exact command instead of retrying it another way, and treat automatic head-branch deletion (the settings rule above) as what stops merged branches accumulating in the first place.
Anchor: `scripts/house/cleanup-worktree.sh` classifies from PR state through the platform CLI before deleting anything, prints the manual command when the remote delete fails, and reports when head-branch deletion is off. The harness's worktree sweep reads only local state, so it can't confirm or refute a squash merge.
Receipts: `docs/handbook/github.md#classify-a-merged-branch-by-its-pr-state-not-by-merge-detection`

## Never delete the branch from the worktree being merged

Don't pass a delete-branch flag from the checkout with the branch open, since it's pinned there and the flag fails noisily.
Remove the worktree first, then the local branch, then the remote through the API.
Anchor: `scripts/house/cleanup-worktree.sh`, run from the main checkout after the PR merges. The harness clears a clean worktree and branch only at session exit, so an earlier deletion is yours to sequence.
Receipts: `docs/handbook/github.md#never-delete-the-branch-from-the-worktree-being-merged`

## Keep credentials out of the repo, the commit, and the chat

Keep env files, account ids, and API keys out of the repo, and set every secret through the platform's secret command, not a config file.
Load a vendor key from an env-file flag at run time, never a committed file.
Run a credentialed diagnostic as a workflow step with no agent in it, so the token stays with the runner and never enters an agent session; in a cloud session, hold a token as a network secret where the proxy can attach it, since anyone using the environment can read its variables.
Anchor: push protection at the remote, backstopped by the `pre-commit` template's staged-secret refusal; remote is the guard, hook the backstop. By default credential files stay readable to a session, auto mode's default allow list includes reading an env file, and a subprocess inherits its environment; a Read deny rule (which a script opening the file still passes), the sandbox's credential deny or mask, and the subprocess scrub variable narrow that, but none is on until configured. The sandbox itself is off by default; from Claude Code 2.1.341, turning it on is enough for it to hide saved SSH, cloud and similar logins from shell commands, with no credentials setting, except in Claude Desktop, which pauses that default unless telemetry is off or the provider is a third party.
Receipts: `docs/handbook/github.md#keep-credentials-out-of-the-repo-the-commit-and-the-chat`

## Scan the built output after scrubbing the build, and plant a canary to prove the scanner fires

Scrub the build environment and hide the secrets file from disk during the build, since an adapter can read that file directly and bypass it.
Scan the built output anyway, and fail the build on an embedded credential or personal data.
Write obviously fake credentials before the CI build and scan after, so a scrub regression fails the PR instead of shipping. An unfired scanner is not evidence of a clean build.
Anchor: `scripts/house/scan-dist-secrets.mjs --self-test` as a CI step after the build, canary written before and removed after. A session-run build inherits that environment unless scrubbed, which the sandbox's credential deny or mask does for the commands it wraps once enabled, so the same applies off CI.
Receipts: `docs/handbook/github.md#scan-the-built-output-after-scrubbing-the-build-and-plant-a-canary-to-prove-the-scanner-fires`

## Give a restricted key exactly one writable scope

Give a key one writable scope and read-only access elsewhere, so a leak has a blast radius statable in one sentence.
Read the scopes off the vendor dashboard the day you issue the key, and cross-check with a live probe of every resource, since the dashboard label and real reach can disagree.
Anchor: a probe test that calls every resource the key can reach and asserts each write outside the one scope fails.
Receipts: `docs/handbook/github.md#give-a-restricted-key-exactly-one-writable-scope`

## Treat a preview URL as production for exposure

A preview URL outside the auth policy leaks what production would, so cover every route with the policy, write down any bypass as a decision, and send an unauthenticated request to each route after any auth or routing change.
Anchor: the deploy script's post-deploy step, sending an unauthenticated request to every route on production and preview hosts.
Receipts: `docs/handbook/github.md#treat-a-preview-url-as-production-for-exposure`

## Label a non-secret as a non-secret

Say beside a deliberately public value that it is public and why, so nobody redacts it by reflex or reads the redaction as proof of sensitivity.
Anchor: `.env.example`, where each public value carries the reason it is safe to commit.
Receipts: `docs/handbook/github.md#label-a-non-secret-as-a-non-secret`

## Ship the community files the platform looks for, and keep issue intake as forms

Ship a code of conduct, a security policy naming a private reporting route and a response time, and a contributing guide: the platform's community-profile check reads a missing one as a gap, and a newcomer reads neglect.
Take issue intake through YAML forms with blank issues disabled, so a report starts structured, not free-text.
The pull-request template already has its own rule above; point here rather than repeating it.
Anchor: `node .house/check.mjs --only=workflows` warns when no security policy sits at the root, in `.github/`, or in `docs/`; confirm the rest of the community profile at adoption, like confirming push protection.
Receipts: `docs/handbook/github.md#ship-the-community-files-the-platform-looks-for-and-keep-issue-intake-as-forms`

## Enforce the branch policy where git resolves the ref, and let the text scan catch only the ways to disable it

Enforce a protected-branch policy inside `.githooks/pre-commit` and `.githooks/pre-push`, where git has already resolved the real repository, HEAD, and ref, not by reading a command's text.
Arm the floor with `core.hooksPath`, set by `house render --apply` and every session start: a hook `.git/config` never points at never runs.
Read the policy from `HEAD:house.json`, never the working tree, so a flipped `branchPolicy` counts only once landed.
Keep the PreToolUse hook's job to verifying the floor is intact (every vendored hook byte-identical to the plugin's copy, `core.hooksPath` pointing at it) and refusing its short disable/bypass list (`--no-verify`, `core.hooksPath` or `include.path` in any form, `GIT_CONFIG_*`, `git replace`, `send-pack`, a `GIT_DIR`-named repo), never inferring a branch or tree from text, since the harness documents text-matched rules as no boundary, lets auto mode push to the default branch by default, and loads no project hooks in a bare or safe-mode session while git still runs its own.
Read `house doctor` for whether the floor is armed here, or `node .house/check.mjs --floor-status` in a session where the plugin is not enabled and `house` is not on PATH (a cloud session, say), since `core.hooksPath` is machine-local state a repo-only checker cannot see.
Anchor: `.githooks/pre-commit` and `.githooks/pre-push` (vendored here, kept executable by render and arming) are the floor; `core.hooksPath` arms it, set by `house render --apply` and a `SessionStart` hook, reported by `house doctor`. `plugins/house/hooks/no-direct-master.sh` treats a tampered or unarmed floor as unarmed and refuses any unreadable git verb. Where the sandbox is on, it write-denies `.git/config` and `.git/hooks` for the commands it wraps, an OS layer under the text scan for a `core.hooksPath` edit, though it is off by default, leaves the vendored `.githooks/` writable, and lets an unsandboxed retry through unless strict mode is set. A cloud session installs no plugin a repo declares (one added to the claude.ai account runs there for that account only), so in a single-repo cloud session the floor is armed by the `SessionStart` entry the github module renders into the committed `.claude/settings.json` (`cloudArming: false` removes it); in an Anthropic-hosted cloud environment a project cloud thread or a multi-repo session applies no repo hooks, so there the remote branch rule above is the only guard unless the account added the plugin.
Receipts: `docs/handbook/github.md#enforce-the-branch-policy-where-git-resolves-the-ref-and-let-the-text-scan-catch-only-the-ways-to-disable-it`

## Don't

Don't leave a gate gap unnamed, or a workflow on default write permissions.
Don't pass a delete-branch flag from the worktree holding the branch.
Don't ship without a code of conduct, a security policy, or a contributing guide, or leave blank issues enabled.
Anchor: each prohibition above is the negative of a rule in this file; that rule names the enforcement.
