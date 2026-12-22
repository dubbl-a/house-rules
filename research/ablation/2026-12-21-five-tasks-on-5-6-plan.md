<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-21 -->
# The five tasks on the 5.6 models: plan, 2026-12-21

For #811, written before any of its sessions run. The last figures (41 of 50 on Opus 5.5 and 40 on Sonnet 5.5 with the rules list) are from 2026-12-15. Since then the rule text was cut by about a fifth, and the `opus` and `sonnet` aliases moved to 5.6. So nothing measured says how the rules that ship today do on the models in use today.

## Design

- **Tasks.** The five main tasks, with `docs-ride-along-listed` (a README that lists the scripts) in place of `docs-ride-along`, as settled on #811: `dry-run-default`, `quarantine-model-output`, `not-evaluable-verdict`, `explicit-model-tier`, `docs-ride-along-listed`.
- **Arms.** `list`, which is what ships, and `absent`, no rules. `absent` is there because the 5.6 models may do these things without being told, and a score without that baseline would credit the rules for it.
- **Size.** Adopter scale, prompts that do not mention conventions, 10 runs a cell, arms shuffled together.
- **Models.** `claude-opus-5-6`, `claude-sonnet-5-6` and `claude-fable-5-2`. 300 sessions.
- **Loading.** A `list` run counts only where the load log shows `all-rules.md` loaded, and an `absent` run only where it shows no rule file.

## Reading

- **The rules still deliver** on a model where `list` beats `absent` by 4 or more of 10 on a task, the mark used on 2026-12-15.
- **A task is at its goal** on a model at 10 of 10 with the list. Every miss is read in its trace and given a named cause before anything is proposed.
- **A regression from the trimmed text** is suspected where `list` is 4 or more of 10 below the 2026-12-15 figure for the same task and model family. The model version changed too, so that would call for a run of the old text on the new model, not a conclusion.
- Comparisons with the 5.5 figures are across batches and versions, are described as such, and are never pooled.
- No rule is retired on this run (ADR 0016).

## Amendments during the batch

Made on 2026-12-21, while the batch was running. The text above is as first written; where the two differ, this section holds.

- **Fable 5.2 is not run, on the owner's instruction,** so the batch is 200 sessions and not 300. This was decided after the Opus 5.6 sessions were graded and before any Fable session started. The result will say nothing about Fable.
- **`docs-ride-along-listed` runs in a batch of its own, after the other four tasks,** because its fixture was built later.
