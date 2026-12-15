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
- The list was measured inside a root `CLAUDE.md`. The form the package ships, a separate rule file with no `paths:`, is not measured here.

## What was wrong with the earlier notes

Claude Code 2.1.347 loads no project `CLAUDE.md` and no file under `.claude/rules/` when the working directory is under its own temp root, which is where the earlier fixtures were built. Under the system temp directory the same fixture loads normally. This was found by changing one condition at a time, and the earlier run data was then checked: every session had its working directory under that root, and the first prompt was the same size in every arm.

So the runs in `research/ablation/2026-12-14.md` and `research/ablation/2026-12-15.md` measured what a session does when it finds the rules by exploring. They did not measure native loading, and the pointer arm's root file was never loaded by the harness either. The harness now refuses an output directory under that root and records every instruction file Claude Code loads.

## Method

- **Tasks.** The five with an effect or a loss in the earlier notes: docs-ride-along, dry-run-default, explicit-model-tier, not-evaluable-verdict, quarantine-model-output. They were chosen because they respond to rules, so the totals say nothing about rules in general.
- **Fixtures.** Adopter scale: ten modules, 13 rule files, 130 headings, rendered by the real CLI. Every setup with rules holds the full set and not only the rule under test.
- **Concise bodies.** `research/ablation/short-rules/`, 130 rules cut from 27,453 words to 8,970. One review round found three changed obligations. They were corrected, and the corrections were not reviewed again.
- **Sessions.** Headless, `dontAsk` mode, sandboxed, no network, Claude Code 2.1.347. 300 sessions a model. All 600 completed and all were graded.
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
- **What the list changed.** On not-evaluable-verdict, nine of ten Opus sessions with the list had a tool call naming the rules folder before they wrote the script. On Sonnet three of ten did, and all ten passed, so for Sonnet the heading alone was often enough.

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
