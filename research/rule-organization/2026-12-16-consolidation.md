<!-- docs-drift-ignore-file: a dated analysis; it names rules that a later change may merge or rename -->
# How to make the rule set smaller without losing anything, 2026-12-16

For #821 and [ADR 0022](../../docs/decisions/0022-trim-rule-text-in-small-reviewed-steps.md). A proposal. No rule has been merged or dropped. Read each figure as of this date.

## Short answer

1. **Stop the regrowth first.** The rules grew from 18,541 words (v0.15.1, 2026-09-29) to 30,046 (v0.27.0, 2026-12-15). The trims of 2026-12-16 took out 3,545.
2. **Then merge rules that overlap and load together.** Five merges take 143 rules to 136 with every instruction kept.
3. **Drop a rule only on proof that holds for every model:** a check that blocks the mistake, or a test each model passes with no rules.
4. **Leave the text of the specialist rules alone.** Sessions in the other repos almost never load it, so cutting it carries risk and saves nearly nothing.

## What was measured

**Growth.** Words in `plugins/house/modules/*/rules/*.md` at each tag, and the word diff of each commit between them. About 2,900 of the 11,500 words came with commits that adapted the package to a Claude Code release (23 commits, picked by title, so a rough split), because the harness-update skill told each run to cite what Claude Code does inside the rule. The change that adds this note moves that to the handbook. The other three quarters came with new rules (115 to 143) and additions to old ones, and the existing limits do not hold that back: the length limits count lines while most rule text sits on very long lines, and the byte record for rules that load together (`coload:bytes` in `house.json`) is rewritten to the current size on every `house render --apply`.

**What sessions load.** The InstructionsLoaded log on the maintainer's machine, 2026-11-15 to 2026-12-16, 92 sessions pooled over the six adopter repos. Sessions that loaded each rule file at least once:

| Rule file | Sessions of 92 |
|---|---|
| docs.md | 26 |
| claude-code.md | 13 |
| testing.md | 5 |
| claude-code-sessions.md | 4 |
| engineering.md | 3 |
| deployment.md | 2 |
| data-pipelines, github, llm-output, security, security-server | 1 each |
| claude-code-hooks, database, evals, retrieval | 0 |

Not every repo has every file, and short sessions count the same as long ones. Nearly all of this is from before the always-loaded list of rule names reached those repos on 2026-12-15, and the log does not record a session opening a rule file by itself. So the figures say how rarely the text arrives on its own, not how often it is read.

The always-loaded list is about 1,300 to 1,600 words in those repos, in every session. So there are two places where shorter helps: the number of rules, which sets the length of the list, and the text of `docs.md` and `claude-code.md`.

**What the checker blocks.** Nineteen violations planted one at a time in a clone of this repo, each followed by a full run of `.house/check.mjs`:

| Result | Violations |
|---|---|
| Blocked (13) | a path that does not exist; an npm command that does not exist; a rule file with no `paths:`; a glob that matches nothing; an em dash in the README; a README over its length limit; an opt-out with no reason; rules that load together past the limit; a skill name that differs from its folder; a committed bypass mode; an unpinned action; a workflow with no `permissions:`; event data in a `run:` block |
| Not caught in a repo's own rule file (4) | no `Anchor:` line; no `## Don't` section; a date in the rule text; a heading that is not an instruction |
| Not caught (2) | a job with no `timeout-minutes`; a new script with no docs edit |

In this repo a blocked mistake is blocked whichever model made it, and every adopter's pull-request workflow runs the checker. A reviewer reran the cases on one adopter: 12 of the 13 were blocked there too. The em dash was not, because three adopters have that scan turned off. The four rule-writing cases are checked only in the files this package ships, so those rules still need their text.

**What a rename costs.** Two of the 143 rule names are quoted outside the shipped copies, both in one repo. ADR 0011 still classes a renamed or removed heading as breaking, so merges go out together in one announced release.

## When an instruction may leave a rule

One of these has to be true, and the pull request says which:

1. **A check blocks the mistake.** Proven by planting it, and the check's message says how to fix it.
2. **Another rule says it,** and that rule is on in the same repos and loads on the same files.
3. **It arrives when needed another way:** a skill, a script's own output, or a template the repo already has.
4. **It cannot apply.** It describes files an adopter is not allowed to edit.
5. **Every model does it anyway.** Tested with no rules on each model in use, never on one alone.

A reason or a fact about a tool can move to the handbook under ADR 0022. An instruction that meets none of the five stays.

## The five merges

| Merge | Rules saved | Ground |
|---|---|---|
| docs: Anchor every claim to a grep-able token; Run the docs gate before pushing and in the build; Don't document a command that does not exist | 2 | 2, same file |
| docs: State a rule as imperative, why, anchor, receipts; Move dates, names, and measured numbers out of rule prose | 1 | 2, same file |
| docs: Keep files under budget; Cut, don't append; Split a file only when splitting narrows what loads | 2 | 2, same file |
| docs: Give every rule file a paths list, into claude-code: Give a domain rule a paths list | 1 | 1 and 2, both load on rule files |
| github: Classify a merged branch by its PR state; Never delete the branch from the worktree being merged | 1 | 2, same file |

Every instruction is kept; only what the merged rules say twice goes. Six of the seven rules removed leave `docs.md`, the file sessions load most.

**The name matters most.** The name is what reaches nearly every session, so a merged name has to carry the cue of each rule it replaces: "grep-able" in the first, what loads together in the third.

**What the merge has to update with it.** The `wrap-up` skill quotes one of these names. So do the handbook sections and their inventory, the plugin's evals for anchoring a claim and for docs edits, and the ablation harness.

**Five merges that were dropped in review.** The first draft also merged rules across files that load on different paths: demoting a gate, the known-answer control, shipping a guard with its code, and pinned defaults (engineering and testing), and the docs check in the pull-request template (github and docs). Engineering rules load on code and testing rules on tests, so in several adopters a session editing a check script or a test-runner config would have lost instructions it gets today.

**Same-file pairs to look at next.** Not yet compared sentence by sentence: the two skill rules in `claude-code.md`, the two failure-stage rules in `retrieval.md`, idempotency and unchanged records in `data-pipelines.md`, and the three credential rules in `github.md`.

## Holding the size down

A trim lasts only if growth has to argue for itself. The gate here could record the total words of the shipped rules, lower the figure whenever a change shortens them, and fail a change that raises it unless the change records a reason. That is how the file length limits already work, but counted in words over the whole set, and never reset by a render. It would run in this repo only. Not built; it is a proposal.

## After the merges

- **One-time setup rules** (push protection, community files, publishing identity, marking a public value as public) could move to the `bootstrap` skill. Most already have a checker finding or warning. Look at these once the merges have settled.
- **The branch-policy rule** in `github.md` mostly describes how the package's own git hooks are built, which an adopter may not edit. Only reading whether the hooks are armed applies there (ground 4).
- **Six rules passed every run with no rules** on Opus 5.5 (10 of 10) and Sonnet 5.5 (5 of 5): anchoring a claim, the known-answer control, the two-sided control, the integrity gate, migrating before a deploy, and checking the served file (`research/ablation/2026-12-15.md`). Fable 5.2 is the missing model. Five runs of each with no rules is 30 sessions. Anchoring a claim is already in a merge above.

## Not recommended

- More sentence-level cuts. The last two passes found about 450 and 110 words, and the second dropped an instruction that review had to restore.
- Shorter text across the whole set. It scored 60 of 100 against 78 on the detail tasks (`research/ablation/2026-12-15-native-load.md`).
- Dropping a rule because its file rarely loads. The session that needs it may be the rare one.
