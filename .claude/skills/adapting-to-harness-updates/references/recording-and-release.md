# Recording and release

## Where the results land

1. **`docs/handbook/sources/harness-survey.md`** gets a new dated section at the end:
   - `## Addendum, YYYY-MM-DD: Claude Code X.Y.Z` for a delta. Link the changelog, then give one
     bullet per change that touches the package, each with its disposition and the file that
     handles it.
   - `## Re-survey, YYYY-MM-DD (Claude Code X.Y.Z)` for a full run. Include the result counts,
     where the bank lives, corrected citations, open questions answered, and open questions
     still open.
2. **The handbook chapter a fact belongs to.** Model and tier facts go in
   `docs/handbook/claude-code.md` as a dated paragraph with a URL per fact. Any other rule's
   reasoning goes in the chapter its rule file's introduction names, under the rule's own heading.
3. **The research bank.** This applies only to a full run. Save facts, classifications,
   verifications, the report, the critic, an `INDEX.tsv`, and a copy of the scripts as run, in a
   dated directory beside the previous run. The bank is outside the repo. Name its path in the
   survey section.

Keep `Claude Code X.Y.Z` in the survey heading. `scripts/check-harness-release.mjs` reads the last
heading that carries it as the baseline, so a heading without it leaves the detector reporting an
older baseline. If an open `harness-update` issue exists from before the watcher stopped filing
them, close it from the PR that adds the section.

Keep the method in the skill and the dates in these records. The skill never carries a version
number or an "as of".

## Shipping

Group the edits into pull requests by module when the reword count is large. A survey section and
a handful of rewords can share one PR. Each pull request adds its own entry under
`## [Unreleased]` in `CHANGELOG.md`; the release PR moves those entries into the version section.

Release, per the repo's version rules:
1. Choose the class. Under ADR 0012, below 1.0 the breaking class (ADR 0011) takes the minor and
   everything else the patch. Rule prose with no heading renamed and no change to the guard's
   deny set is a patch.
2. Bump `plugins/house/.claude-plugin/plugin.json` and `plugins/house/.codex-plugin/plugin.json` (same version; `tests/codex-plugin.test.mjs` fails until they match), the pin in `house.json`, and every release tag
   in `README.md`'s install section and in `SECURITY.md` (`tests/readme-pin.test.mjs` fails until they match).
3. Cut the CHANGELOG section. Its summary sentence names the class and the ADR it follows.
   When pull requests landed on main after the release branch was cut, merge `origin/main` into
   the branch rather than rebasing it: a rebase re-conflicts on `CHANGELOG.md` at every commit,
   while the merge conflicts once, and the squash-merge collapses the history either way. Move
   main's `## [Unreleased]` entries into the version section and rewrite the summary to name them.
   Git places an entry by the lines around it, so a merge can put a new entry in the wrong
   section, or repeat a `### ` heading, with no conflict to show it. After each merge of main,
   check by count: the version section holds every entry of main's `## [Unreleased]` plus the
   release's own, each `### ` heading appears once, and `## [Unreleased]` is empty. When a later
   merge conflicts again, rebuild the section from main's entries instead of editing the conflict.
4. Run `node plugins/house/scripts/house render --apply --repo .`, then run the gate with
   `npm run verify`.
5. The maintainer squash-merges on green CI.
6. `.github/workflows/release.yml` does the rest on that push to main: it tags the merge commit,
   creates the GitHub release from the CHANGELOG section, then opens a `render --apply` pull
   request in each adopting repo with recent activity (see "Skipping a quiet adopter") and
   squash-merges it once its checks pass (it reads their
   Actions runs; the sync token needs Contents rw, Pull requests rw, and Actions read). When a sync leg fails,
   fix the cause and use "Re-run failed jobs" on that run, not "Re-run all jobs". The installed
   plugin follows the marketplace when its auto-update is on (it is on for the maintainer's
   machine); otherwise run `claude plugin update house-rules@house-rules`.

### Skipping a quiet adopter

Each sync leg first reads the adopter's default branch, and syncs only if a commit there in the
last `ACTIVE_DAYS` days (set in `release.yml`) is real work. The sync's own `chore: sync
house-rules X.Y.Z` commits and commits by `dependabot[bot]` or `github-actions[bot]` do not count,
and any other author does. `scripts/adopter-activity.mjs` decides. A quiet adopter's leg passes
without checking the repo out, and says so in a notice and the run summary. A lookup that fails or
cannot be read fails the leg.

A skipped adopter needs nothing until it has a real commit again. The next release's sync then
covers it, or run the manual sync below for the latest release; the threshold applies to both. A
manual run takes the script from the release tag, so it fails every leg for a release tagged before
the script existed.

### Holding the adopter sync

To publish a release without syncing the adopters, put the `hold-sync` label on the release PR
before merging. The label is read when the push to main lands: the workflow finds the pull request
that merged as that commit and checks its labels, and the squash merge makes that match exact.
Adding the label after the merge is too late if the run has already read it, and it cannot stop a
sync that has started. Decide before merging.

A held release is still tagged and published. The `hold-note` job skips the sync, writes a note to
the run summary, and opens an issue titled `Adopter sync held for vX.Y.Z` so the hold is not
forgotten. Create the label once:

```
gh label create hold-sync --description "Publish the release, hold the adopter sync" --color FBCA04
```

If the workflow cannot find the merged release PR to read its labels (the lookup is tried three
times, 10 seconds apart), it holds the sync too and says so in the issue: it never syncs on a
guess.

Run the held sync later from main, naming the released version. It only runs while that version
is still the latest release, since a sync of an older tag would roll the adopters back and the run
refuses it; once a newer release exists, that release's sync covers the held one:

```
gh workflow run release.yml --ref main -f version=X.Y.Z
```

That run does only the sync, and closes the held-sync issue for that version once every leg
finishes. A manual run never tags or releases. To retry a failed release, use "Re-run failed jobs"
on the push's run.

Every leg, push or manual, re-checks that its version is still the latest release right before it
pushes and before it merges. A leg that finds a newer release skips with a notice and does not fail;
at merge time it closes its own pull request and branch first, and fails if that close fails, so no
rollback pull request is left open behind a green run. An empty latest-release lookup fails the leg.
Only the seconds between the merge-time check and the merge remain open, so an older sync cannot
realistically roll an adopter back past a newer one.

## How an update reaches the maintainer

Nothing in this path asks the maintainer to remember a command or a folder; the one human step
arrives in their inbox.

1. `.github/workflows/harness-watch.yml` runs hourly on GitHub. When the changelog shows a version
   newer than the last survey heading, it fires the claude.ai routine "house-rules harness triage"
   once per version (remembered in the Actions cache) and opens no issue.
2. The routine runs the prompt in [routine-prompt.md](routine-prompt.md) in a cloud session on the
   maintainer's plan: survey, rewords, refuter rounds until clean, release prep when rules change,
   `npm run verify`, a ready pull request, then one email to the maintainer through a send-only
   Gmail connector. The routine builds every opportunity in that PR, larger ones included. When a
   release has nothing to adopt, it opens no PR: it comments the triage on the rolling
   issue titled `Survey pending: Claude Code updates checked, nothing to adopt yet`, and the next
   PR records those versions and closes it.
   When the delta adds a model, changes a default model or effort, or Anthropic's model guidance
   changed, it also runs the model path
   ([model-evaluation.md](model-evaluation.md)), proposes the rule changes in that PR, and opens a
   `Re-measure: <research note>` issue for each departure whose research measured an older model.
3. The maintainer reads the pull request's plain summary and merges it, usually from the GitHub app.
4. `.github/workflows/release.yml` releases and syncs, as in Shipping step 6.

`routine-prompt.md` is the copy of record. The routine itself lives on claude.ai, so a change to
the prompt there must be copied into that file in the same pull request, and the reverse.

A refuter is worth sending when a rewording touches a hook, the guard, the model tiers, or text
every adopter vendors. For a small text change the gate covers, reading the diff is usually
enough.
