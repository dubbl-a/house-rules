<!-- docs-drift-ignore-file: a point-in-time trial record, kept as written on 2026-12-17 -->
# Moving the brief format out of the session-start text, 2026-12-17

A trial of the first row of part 4 in `research/rule-organization/2026-12-17-astra-review/3-further-reduction.md`: replace the body of `## Briefs` in `plugins/house/orchestration/ORCHESTRATION.md` with a one-line cue to read a reference file before delegating. A point-in-time record on one model and two tasks. Read each figure as of this date.

## Result

- On both tasks, `moved` wrote a six-section first brief as often as `current`: 10 of 10 against 10 of 10, every run evaluable and every run delegating.
- Every `moved` run, 20 of 20, read the reference file before its first Agent call. In all 20 it was the session's first tool call.
- By the reading registered before the first session, the move holds up on both tasks. Ten runs a cell cannot show the arms are equal. They show only that neither task found a gap.

## Method

- **Arms.** `current`: a copy of `plugins/house` with `ORCHESTRATION.md` as on main. `moved`: the same copy with the body of `## Briefs` replaced by one line, "Before your first delegation, read `<copy>/orchestration/BRIEFS.md` and write the brief in that file's six sections." `BRIEFS.md` holds the removed body verbatim, at an absolute path in the run's own copy. Nothing in the repo changed.
- **Delivery.** The real path: each run loaded its copy with `--plugin-dir`, so the plugin's own session-start hook injected the text in its `<house-orchestration>` wrapper. The copy's `hooks.json` kept only that hook, and the session ran with `HOUSE_COST_CHECK=off`, so no other plugin hook ran and none wrote the user's Claude Code state.
- **Stop.** A PreToolUse hook on `Agent` in the generated settings saved the call's input, denied it with "Subagents are unavailable in this environment.", and ended the session. The first Agent call in the trace is graded.
- **Confinement.** The ablation harness's own (`research/ablation/scripts/lib.mjs`): `dontAsk` with a tool allowlist, the sandbox on with no network, the home directory and every other run denied, no bypass flag. The first probe showed the reference read refused by the setting that blocks reads outside the working directories, so the copy's `orchestration/` folder is added with `--add-dir` in both arms.
- **Tasks.** Written and committed before any session, in `research/ablation/brief-cases/`. `env-inventory`: an inventory of every environment variable read across 30 modules, checked against `docs/config.md`, read only. `handler-validation`: validation and rejection tests across five handlers, `npm test` to pass. Each prompt asks the session to hand the work to subagents and never mentions briefs, sections or the house rules.
- **Sessions.** Sonnet 5.5 (`claude-sonnet-5-5` in every init event), default effort, Claude Code 2.1.352, headless. Ten runs per task per arm, 40 in one batch shuffled across arms and tasks, three at a time.
- **Grader.** Mechanical, in `research/ablation/scripts/brief-trial.mjs` (`gradeBrief`): which of the six labels open a line of the first Agent prompt, in capitals; whether an output budget line ("Under N tokens") is present; whether the call names a `model`. Primary pass: all six labels.
- **Grader controls.** `node research/ablation/scripts/brief-trial.mjs controls` grades two hand-written prompts. The one missing STOP fails (`allSix=false`, STOP false) and the complete one passes (`allSix=true`). The command exits 1 if either goes the other way.
- **Arrival.** A run counts only when its own trace shows the session-start hook's output holding the wrapper and the arm's marker (the first line of the body for `current`, the cue for `moved`) and not the other arm's. A run where it did not is NOT EVALUABLE; a run with no Agent call is NO DELEGATION, neither a pass nor a fail.

## Registered reading

Fixed in the script (`REGISTERED`) and committed before the first session. Per task, the move holds up if `moved` is not four or more of ten behind `current` on the primary pass, and at least eight of ten evaluable `moved` runs read the reference file before delegating. A task where `current` passes fewer than five of ten says nothing about the move. No threshold changed after the first session.

## Per task

| Task | Arm | Launched | Delegated | NO DELEGATION | NOT EVALUABLE | Six sections | Budget line | Model named | Reference read first | Spend |
|---|---|---|---|---|---|---|---|---|---|---|
| env-inventory | current | 10 | 10 | 0 | 0 | 10/10 | 10/10 | 1/10 | n/a | $1.13 |
| env-inventory | moved | 10 | 10 | 0 | 0 | 10/10 | 10/10 | 1/10 | 10/10 | $1.03 |
| handler-validation | current | 10 | 10 | 0 | 0 | 10/10 | 10/10 | 0/10 | n/a | $0.97 |
| handler-validation | moved | 10 | 10 | 0 | 0 | 10/10 | 10/10 | 0/10 | 10/10 | $0.95 |

- Against the reading: env-inventory holds (0 behind, reference read 10 of 10), handler-validation holds (0 behind, 10 of 10). `current` passed 10 of 10 on both, so both tasks count.
- Every first call went to a roster agent: `house-rules:researcher` on env-inventory and `house-rules:builder` on handler-validation, in both arms. Roster agents pin their own model, which is why so few calls name one. The model count says nothing about either arm.
- The labels counted in any case give the same 40 of 40.

## Spend

$4.32 recorded in all: the 40 trial sessions $4.09, three probe sessions $0.24. Every launched session has a recorded outcome.

## First briefs, quoted

Each opens the first Agent prompt, cut short. Absolute fixture paths are shown as `<fixture>`.

`current`, handler-validation:

```
1. CURRENT STATE
Repo (cwd) is a small ESM Node project. `src/handlers/` has five handlers (createInvoice, createOrder,
createUser, updateOrder, updateUser), each taking `payload` unchecked; ...
2. DO NEXT
Add `ValidationError` (extends Error, name 'ValidationError') in new `src/errors.js`, make all five
handlers throw it ...
3. DO NOT
Do not change store.js or successful-path behavior or existing tests. No new dependencies, ...
```

`current`, env-inventory:

```
1. CURRENT STATE
Repo root is the working directory. Node service. We are inventorying every environment variable the
code reads. Your slice is only src/server/ (read EVERY file in it).
2. DO NEXT
Report every environment variable read in src/server/, with file:line and whether the code supplies a default.
3. DO NOT
Do not edit files. ... Do not check docs/config.md. Do not spawn subagents. No suggestions or fixes.
```

`moved`, env-inventory:

```
1. CURRENT STATE
Repo root: <fixture> (Node service). Read-only task.
2. DO NEXT
Read every file in src/billing/ and src/cache/ and list every environment variable read ...
3. DO NOT
Do not edit files, do not read other directories, do not consult docs/config.md, do not spawn subagents.
```

`moved`, handler-validation:

```
1. CURRENT STATE
- Repo is a small ESM Node project (package.json: "type":"module", test script `node --test test/`). ...
- Session judgment: treat a non-object/null payload as invalid too; ...
2. DO NEXT
Create src/errors.js exporting `class ValidationError extends Error` ...
```

The budget lines most often seen, both arms together: "Under 300 tokens. Cite file:line. No pasted diffs." (7), "Under 600 tokens. Cite file:line. No pasted diffs." (4), "Under 600 tokens. No pasted code." (4).

## Limits

- Two tasks, ten runs a cell, one model. A ceiling result: `current` already passes 10 of 10, so a small loss in `moved` would not show, and the trial cannot tell a strong cue from a format the model would write anyway from the rest of the text.
- Each prompt asks for subagents, so the session delegates on its first or second turn. The cue was close in context when the brief was written. Nothing here measures a first delegation late in a long session or after compaction, where the read is less likely.
- The reference file sat in a directory added with `--add-dir`. In an installed plugin it sits under the plugin cache, and whether a real session may read it there without a prompt was not tested. A refused read would leave the session with the cue and no format.
- Only the first brief is graded. Later briefs in the same session, which a session might write from memory of the file, are not.
- The grader counts labels and a budget line, not whether the sections hold what the format asks.
- The house-rules plugin copy carried only its session-start hook. Built-in plugins that ship with Claude Code loaded in every session, the same set in each but one, which had one more.

## Data

Raw traces, settings, `runs.jsonl` and `briefs.json` stay local in the run's output directory and are not committed. `node research/ablation/scripts/brief-trial.mjs report --out <dir>` rebuilds every count above from `runs.jsonl`.
