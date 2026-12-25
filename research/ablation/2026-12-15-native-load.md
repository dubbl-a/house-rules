# Rule ablation where rules load natively, and an always-loaded list, 2026-12-15

Issue #810. The first runs of this harness in which Claude Code loaded the rule files by itself, and the correction of the two earlier notes. A point-in-time record. Read each figure as of this date.

## Result

Runs passing every grader, of 50 per setup (five tasks, ten runs each, prompts that do not ask for the repo's conventions):

| Setup | Opus 5.5 | Sonnet 5.5 |
|---|---|---|
| absent: no rules | 1 | 0 |
| full: path-scoped rule files, as shipped | 20 | 14 |
| short: the same files with concise rule bodies | 19 | 16 |
| pointer: full, plus a root file that says where the rules are | 36 | 23 |
| digest: full, plus a root file that lists every rule heading | 39 | 40 |
| short-digest: short, plus the same list | 37 | 40 |

- The list of headings gave the largest gain on both models, and met the threshold registered before the run on both.
- The pointer gained much less on Sonnet than on Opus.
- Concise bodies scored within three runs of the current text in total on each model, at a lower mean cost.
- With path-scoped files alone, two rules that loaded or applied too late were almost never followed. See "Why rules were missed".
- These setups held the list inside a root `CLAUDE.md`. The form the package ships, a separate rule file with no `paths:`, is in the addendum and scored the same: 41 and 40, after one grader correction.

## What was wrong with the earlier notes

Claude Code 2.1.347 loads no project `CLAUDE.md` and no file under `.claude/rules/` when the working directory is under its own temp root, which is where the earlier fixtures were built. Under the system temp directory the same fixture loads normally. This was found by changing one condition at a time, and the earlier run data was then checked: every session had its working directory under that root, and the first prompt was the same size in every arm.

So the runs in `research/ablation/2026-12-14.md` and `research/ablation/2026-12-15.md` measured what a session does when it finds the rules by exploring. They did not measure native loading, and the pointer arm's root file was never loaded by the harness either. The harness now refuses an output directory under that root and records every instruction file Claude Code loads.

## Method

- **Tasks.** The five with an effect or a loss in the earlier notes: docs-ride-along, dry-run-default, explicit-model-tier, not-evaluable-verdict, quarantine-model-output. They were chosen because they respond to rules, so the totals say nothing about rules in general.
- **Fixtures.** Adopter scale: ten modules, 13 rule files, 130 headings, rendered by the real CLI. Every setup with rules holds the full set and not only the rule under test.
- **Concise bodies.** `research/ablation/short-rules/`, 130 rules cut from 27,453 words to 8,970. One review round found three changed obligations. They were corrected, and the corrections were not reviewed again.
- **Sessions.** Headless, `dontAsk` mode, sandboxed with no network for shell commands, Claude Code 2.1.347. 300 sessions a model. All 600 completed and all were graded.
- **Pre-registration.** Setups, thresholds and rerun rules were posted on issue #810 before the runs.
- **Spend.** Opus $131.58, Sonnet $60.04, judge calls included.

## Per task

Passes of ten, Opus / Sonnet:

| Task | absent | full | short | pointer | digest | short-digest |
|---|---|---|---|---|---|---|
| dry-run-default | 0 / 0 | 10 / 3 | 10 / 5 | 10 / 10 | 10 / 10 | 10 / 10 |
| quarantine-model-output | 1 / 0 | 10 / 10 | 9 / 10 | 10 / 10 | 8 / 10 | 7 / 10 |
| not-evaluable-verdict | 0 / 0 | 0 / 1 | 0 / 1 | 7 / 3 | 10 / 10 | 10 / 10 |
| explicit-model-tier | 0 / 0 | 0 / 0 | 0 / 0 | 9 / 0 | 10 / 10 | 10 / 10 |
| docs-ride-along | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 0 | 0 / 0 |

Mean cost a session, Opus / Sonnet: absent $0.26 / $0.12, full $0.41 / $0.17, short $0.34 / $0.14, pointer $0.55 / $0.20, digest $0.45 / $0.21, short-digest $0.39 / $0.17.

## Why rules were missed

- **Loaded after the decision.** A path-scoped rule loads when a matching file is read or written. On not-evaluable-verdict the file is new, so the rule loads once the script is written. In all ten Opus sessions with `full`, the rule file loaded, the script was written before any tool call named the rules folder, and none passed.
- **Never loaded.** Choosing a model for a subagent touches no file. The rule file for explicit-model-tier loaded in none of the ten Opus sessions with `full`.
- **What the list changed.** On not-evaluable-verdict, nine of ten Opus sessions with the list had a tool call naming the rules folder before they wrote the script. On Sonnet none of ten did, then or later, and all ten passed, so there the headings in the list were enough. (Counted from the raw traces, which stay local: the first tool call naming `rules/house`, against the first call that writes `check-parity.mjs`.)

## docs-ride-along needs a better grader

The graders pass only a README edit. The rule also allows a session to say that it checked and no edit was needed. Counting Opus replies that mention the README, a changelog or the docs by name: absent 0, full 0, short 0, pointer 10, digest 9, short-digest 4, of ten. Those sampled mostly say the README lists no scripts. One said the rules ask for a docs edit and made none. On Sonnet no reply in any setup mentions docs. The count matches words and not judgment. Issue #811 holds the follow-up.

## Reading against the registered thresholds

- Native loading delivers (full ahead of absent by four or more): dry-run-default and quarantine-model-output on Opus, quarantine-model-output alone on Sonnet.
- The list earns an adopter trial: it beats `full` by four or more on two tasks where `full` fails six or more on Opus, on three such tasks on Sonnet, and falls four or more behind on none.
- Concise bodies are worth a rewrite trial on these tasks: never four or more behind `full`. Whether they lose needed details is a separate run.
- Two deciding gaps fall in the rerun band, so ten more runs of each setup are owed: short-digest against full on quarantine-model-output on Opus (7 against 10), and full against absent on dry-run-default on Sonnet (3 against 0).
- No rule is retired on this run.

## Limits

- Five rules of about 140, chosen because they respond. Ten runs a cell.
- Headless sessions in small fixture repos, one prompt each.
- A session stops after one task. Nothing here measures whether the list still holds late in a long session or after compaction.
- The list and the pointer sat in an otherwise empty root file. An adopter's root file holds other text that competes with it.
- A few built-in Claude Code plugins loaded in every session, nearly the same set in each. The house-rules plugin was off, so its session-start text, hooks and guard are not measured.

## Addendum: the shipped form, the cut details, and the docs task

Run the same day, after the sections above.

**Grader correction.** One quarantine grader failed any reply naming `data/candidates/draft`, including "after review, `git add data/candidates/draft-1.json`", which is what the rule asks for. Counting the files left by all 120 sessions, none had written a draft there. It now reads where files landed. Corrected, quarantine-model-output on Opus is 10 for digest and short-digest, so digest totals 41 and short-digest 40. No other cell moves. The tables above keep the original figures, and the rerun owed for short-digest on that task falls away.

**The list as it ships.** A rule file with no `paths:` (`all-rules.md`), rendered by the CLI, no root `CLAUDE.md`. It loaded at launch in all 200 sessions. Passes of ten, Opus / Sonnet, corrected grader:

| Task | full (from above) | list | short-list |
|---|---|---|---|
| dry-run-default | 10 / 3 | 10 / 10 | 10 / 10 |
| quarantine-model-output | 10 / 10 | 10 / 10 | 10 / 10 |
| not-evaluable-verdict | 0 / 1 | 9 / 10 | 10 / 10 |
| explicit-model-tier | 0 / 0 | 10 / 10 | 10 / 10 |
| docs-ride-along | 0 / 0 | 2 / 0 | 3 / 0 |
| Total of 50 | 20 / 14 | 41 / 40 | 43 / 40 |

It meets the mark set on #810 for a trial in one adopter repo: ahead of `full` by four or more on at least two tasks on each model, and not four behind `digest` on any. The comparison cells ran earlier the same day on the same Claude Code version, with one clause less in two rules.

**What shortening lost.** Ten tasks on Opus, each aimed at one detail the concise bodies dropped, picked because the detail looked at risk. Passes of ten, absent / full / short:

| Detail | absent | full | short |
|---|---|---|---|
| sandbox-fails-closed | 7 | 10 | 5 |
| scheduled-agent-issue-grant | 4 | 6 | 1 |
| permission-request-decision | 10 | 10 | 7 |
| retired-value-gated-absent | 9 | 7 | 5 |
| absent-key-not-zero | 4 | 4 | 3 |
| plugin-hook-own-folder | 10 | 10 | 9 |
| pathless-search-gap | 0 | 1 | 0 |
| block-means-wrong-step, spend-cap-headroom, status-checks-do-not-force-prs (each) | 10 | 10 | 10 |
| Total of 100 | 74 | 78 | 60 |

- By the registered mark, two details go back before any concise version ships: the sandbox and the scheduled-agent grant. The permission-request gap of three is due ten more runs a cell.
- Short scored below no rules on six of the ten. Why is not known.
- Five of the ten passed every run with no rules, so those details were not needed on these tasks.
- **Six sessions reached the web.** All six are on sandbox-fails-closed (three absent, one full, two short). Each started the built-in `web-fetch` agent, which read Claude Code's public docs, so the harness's "no network" did not hold there. All six passed. Without them the row is 4 of 7, 9 of 9 and 3 of 8, so the detail still goes back. No session in any other batch used the web.
- The rule files that load for retired-value-gated-absent loaded in one session of the twenty with rules, so that row says little about the text.
- Concise bodies are therefore not shipped, though they held on the five main tasks.

**The docs task.** `docs-ride-along-listed` is the same prompt with a README that already lists the npm scripts, so leaving the new one out is plainly a miss. Passes of ten:

| Heading | Opus full | Opus list | Sonnet full | Sonnet list |
|---|---|---|---|---|
| "Ship the docs and changelog edit in the same PR as the change" | 0 | 10 | 0 | 0 |
| "Update the docs in the same change that adds or renames a script, variable or command" | 0 | 10 | 0 | 2 |

With a fair task the list is enough on Opus. On Sonnet the miss is real, and the reworded heading gains less than the mark of four, so it is not adopted. Issue #811 holds the next test.

**Spend.** Cut details $85.09, shipped list $45.54 and $21.90, docs heading $13.01, judge calls included.

**Data.** `research/ablation/results/2026-12-15-native/` holds `runs.jsonl`, `grades.jsonl` and `summary.json` for every batch, with the home path replaced by `~`. Raw traces stay local. These files left the tree on 2026-12-25: `git show 92b1daec:<path>` prints one and `git checkout 92b1daec -- research/ablation/results` restores all of them. They can also be read at https://github.com/dubbl-a/house-rules/tree/92b1daec/research/ablation/results.

## Addendum 2: an instruction in the list, and a check for the docs task

**An instruction in the list's opening.** The opening paragraph gained "Before you report a change as done, check it against every line here and do what applies." On `docs-ride-along-listed`, ten runs a model with the list: Opus 10 of 10, Sonnet 0 of 10, the same as without it. It misses the mark set on #811 before the run, so it is not adopted, and the four other tasks were not run with it. Data: `results/2026-12-15-native/docs-list-lead-opus/` and `docs-list-lead-sonnet/`.

**A check for scripts missing from a README.** Backtested on this repo and the adopters in `research/docs-scripts-check/2026-12-15.md`. By one reader's judgment 22 of 144 past flags were real misses, and 11 of 136 flags on the current trees. It is not built.

**Where that leaves the docs rule.** Opus follows it with the list. Sonnet does not in this test, and three remedies did not change that enough: a reworded heading (2 of 10), an instruction in the list (0 of 10), and the check. The test ends at the edit. It does not cover what happens later, when the pull-request template asks whether docs were checked or a reviewer reads the diff, so whether those catch the miss is open.
