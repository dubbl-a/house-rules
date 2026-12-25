<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-25 -->
# The trimmed rule text against the text before it: plan, 2026-12-25

Written before any of its sessions run. Release 0.33.0 cuts the rule files from 24,037 words to about 20,500, by dropping repeats, second reasons and notes on how a check works, and a few pieces of ordinary advice. Rewriting every rule to about a third of its length lost details before (60 of 100 against 78, `research/ablation/2026-12-15-native-load.md`). Does this smaller cut lose any?

- **Setups.** `before`, the text at `d7533f5`, which has only the first, reviewed cut of background. `after`, the text to be shipped. Both rendered with the rule names listed as they are today, so only the rule bodies differ.
- **Tasks.** `dry-run-default`, `quarantine-model-output`, `not-evaluable-verdict` and `explicit-model-tier`, from `2026-12-25-one-rules-list-plan.md`.
- **Changed before any session ran.** The first version of this plan also had `docs-ride-along-listed` and seven detail tasks. Their fixtures need an option of the fixture builder that this session's permission rules refuse. A check of `research/ablation/detail-cases/targets.json` against the trimmed rules found the tested sentence of all eight still there word for word, so they would mostly have compared a sentence with itself.
- **Size.** Five runs a cell on `claude-sonnet-5-6`, adopter scale, prompts that do not mention conventions. `before` reuses that plan's `twice` runs, so 20 new sessions. Stops at $12.
- **Scoring.** `grade.mjs`, as for the `before` runs.
- **Reading.** The shorter text ships when `after` is no more than 2 of 20 behind and no task is 3 or more of 5 behind. A task that is 3 or more behind gets its rule's old wording back, and that rule ships uncut. Every `after` miss is read in its trace for a sentence the cut removed.
- **Limits.** Four tasks touch few of the rules, so this catches a broad loss, not the loss of one detail elsewhere. The line-by-line reviews cover that. The two setups did not run at the same time.
