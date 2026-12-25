<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-25 -->
# The trimmed rule text against the text before it: plan, 2026-12-25

Written before any of its sessions run. Release 0.33.0 cuts the rule files from 24,116 words, by dropping repeats, second reasons and notes on how a check works, and a few pieces of ordinary advice. Rewriting every rule to about a third of its length lost details before (60 of 100 against 78, `research/ablation/2026-12-15-native-load.md`). Does this smaller cut lose any?

- **Setups.** `before`, the text at `d7533f5`, which has only the first, reviewed cut of background. `after`, the text to be shipped. Both rendered with the rule names listed as they are today, so only the rule bodies differ.
- **Tasks.** The five of `2026-12-25-one-rules-list-plan.md`, and the seven detail tasks whose sentence is still in a rule: `absent-key-not-zero`, `block-means-wrong-step`, `retired-value-gated-absent`, `sandbox-fails-closed`, `scheduled-agent-issue-grant`, `spend-cap-headroom`, `status-checks-do-not-force-prs`. The seven were written to catch a detail that shortening drops.
- **Size.** Five runs a cell on `claude-sonnet-5-6`, adopter scale, prompts that do not mention conventions. The five list tasks reuse that plan's `twice` runs as `before`, so 95 new sessions. Stops at $40.
- **Scoring.** The five tasks by `grade.mjs`. The detail tasks' checks are read from the saved files by an agent that is not told which setup a result came from.
- **Reading.** The shorter text ships when `after` is no more than 4 of 60 behind and no task is 3 or more of 5 behind. A task that is 3 or more behind gets its rule's old wording back, and that rule ships uncut. Every `after` miss is read in its trace for a sentence the cut removed.
- **Limits.** Twelve tasks touch few of the 136 rules, so this catches a broad loss, not the loss of one detail elsewhere. The line-by-line review covers that.
