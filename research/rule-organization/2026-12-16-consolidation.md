<!-- docs-drift-ignore-file: a dated analysis; it names rules that a later change may merge or rename -->
# How to make the rule set smaller without losing anything, 2026-12-16

For #821 and [ADR 0022](../../docs/decisions/0022-trim-rule-text-in-small-reviewed-steps.md). A proposal. No rule has been merged or dropped. Read each figure as of this date.

## Short answer

1. **Stop the regrowth first.** The rules grew from 18,541 words (v0.15.1, 2026-09-29) to 30,046 (v0.27.0, 2026-12-15). The trims of 2026-12-16 took out 3,545.
2. **Then merge rules that overlap.** Ten merges take 143 rules to 131 with every instruction kept.
3. **Drop a rule only on proof that holds for every model:** a check that blocks the mistake, or a test each model passes with no rules.
4. **Leave the text of the specialist rules alone.** Sessions in the other repos almost never load it, so cutting it carries risk and saves nearly nothing.

## What was measured

**Growth.** Words in `plugins/house/modules/*/rules/*.md` at each tag. Commits whose title names the harness, Claude Code, a version or a survey added 7,657 words and removed 1,032 since 2026-09-01 (32 commits, matched by title, so a rough split). The cause is written down: the harness-update skill told each run to cite what Claude Code does inside the rule. The change that adds this note moves that to the handbook.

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

The always-loaded list is 1,293 to 1,588 words in those repos, in every session. So there are two places where shorter helps: the number of rules, which sets the length of the list, and the text of `docs.md` and `claude-code.md`.

**What the checker blocks.** Nineteen violations planted one at a time in a clone of this repo, each followed by a full run of `.house/check.mjs`:

| Result | Violations |
|---|---|
| Blocked (13) | a path that does not exist; an npm command that does not exist; a rule file with no `paths:`; a glob that matches nothing; an em dash in the README; a README over its length limit; an opt-out with no reason; rules that load together past the limit; a skill name that differs from its folder; a committed bypass mode; an unpinned action; a workflow with no `permissions:`; event data in a `run:` block |
| Not caught in a repo's own rule file (4) | no `Anchor:` line; no `## Don't` section; a date in the rule text; a heading that is not an instruction |
| Not caught (2) | a job with no `timeout-minutes`; a new script with no docs edit |

A blocked mistake is blocked whichever model made it, and every adopter's pull-request workflow runs the checker. The four rule-writing cases are checked only in the files this package ships, so those rules still need their text.

**What a rename costs.** Two of the 143 rule names are quoted outside the shipped copies, both in one repo. ADR 0011 still classes a renamed or removed heading as breaking, so merges go out together in one announced release.

## When an instruction may leave a rule

One of these has to be true, and the pull request says which:

1. **A check blocks the mistake.** Proven by planting it, and the check's message says how to fix it.
2. **Another rule says it,** and that rule is on in the same repos and loads on the same files.
3. **It arrives when needed another way:** a skill, a script's own output, or a template the repo already has.
4. **It cannot apply.** It describes files an adopter is not allowed to edit.
5. **Every model does it anyway.** Tested with no rules on each model in use, never on one alone.

A reason or a fact about a tool can move to the handbook under ADR 0022. An instruction that meets none of the five stays.

## The ten merges

| Merge | Into | Rules saved | Ground |
|---|---|---|---|
| Anchor every claim to a grep-able token; Run the docs gate before pushing; Don't document a command that does not exist | one docs rule: name only files and commands that exist, and run the docs check before pushing | 2 | 1 |
| Give every rule file a paths list (docs); Give a domain rule a paths list (claude-code) | the claude-code rule | 1 | 1, 2 |
| State a rule as imperative, why, anchor, receipts; Move dates, names, and measured numbers out of rule prose | one docs rule on how to write a rule | 1 | 2 |
| Keep files under budget; Cut, don't append; Split a file only when splitting narrows what loads | one docs rule on size | 2 | 1, 2 |
| Demote a gate that has been wrong (engineering); Keep a demoted check running (testing) | one testing rule | 1 | 2 |
| Pin a framework default (engineering); Explain a test-runner config quirk (testing) | the engineering rule | 1 | 2 |
| Prove a check can fail (engineering); Ship every gate with both controls (testing) | one testing rule | 1 | 2 |
| Land a build-time guard with the code it protects (engineering); Test the guard itself (testing) | one testing rule | 1 | 2 |
| Classify a merged branch by its PR state; Never delete the branch from the worktree being merged | one github rule naming `cleanup-worktree.sh` | 1 | 2, 3 |
| Make the PR template force a docs-check answer (github); Ship the docs and changelog edit in the same PR (docs) | the docs rule | 1 | 2, 3 |

All six adopters have every module these merges cross. Estimated saving, not measured: 1,200 to 1,500 words of rule text, most of it in `docs.md`, and about a tenth of the always-loaded list.

Two risks to check in review. The name is what reaches most sessions, so a merged name has to carry the cue of each rule it replaces. And a rule moved between files loads on different paths, so each file that loses a rule is checked against its sentences.

## After the merges

- **One-time setup rules** (push protection, community files, publishing identity, marking a public value as public) could move to the `bootstrap` skill. Most already have a checker finding or warning. Look at these once the merges have settled.
- **The branch-policy rule** in `github.md` mostly describes how the package's own git hooks are built, which an adopter may not edit. Only reading whether the hooks are armed applies there (ground 4).
- **Six rules passed every run with no rules** on Opus 5.5 (10 of 10) and Sonnet 5.5 (5 of 5): anchoring a claim, the known-answer control, the two-sided control, the integrity gate, migrating before a deploy, and checking the served file (`research/ablation/2026-12-15.md`). Fable 5.2 is the missing model. Five runs of each with no rules is 30 sessions. Three of the six are already in the merges above.

## Not recommended

- More sentence-level cuts. The last two passes found about 450 and 110 words, and the second dropped an instruction that review had to restore.
- Shorter text across the whole set. It scored 60 of 100 against 78 on the detail tasks (`research/ablation/2026-12-15-native-load.md`).
- Dropping a rule because its file rarely loads. The session that needs it may be the rare one.
