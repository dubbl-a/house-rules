<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-25 -->
# Rule text with its anchors in comments against the text before it: plan, 2026-12-25

Written before any of its sessions run. PR #1013 puts each rule's `Anchor:` line in a comment that Claude Code drops, removes the `## Don't` sections, and does the same to the lines of the `AGENTS.md` block that only other agents need. A session gets 16,473 words of rule text, from 20,401. The change was reviewed by reading only. Does a session still do what the rules ask?

- **Setups.** `before` is the rule text on `main`, unchanged since it passed 20 of 20 (`2026-12-25-trimmed-rules.md`); those runs are not repeated. `after` is the branch at `3566fd54`: rule files, `AGENTS.md` block, `all-rules.md` and a `CLAUDE.md` that imports `AGENTS.md`, all written by its own CLI.
- **Tasks.** The same four: `dry-run-default`, `quarantine-model-output`, `not-evaluable-verdict`, `explicit-model-tier`.
- **Size.** Five runs a task on `claude-sonnet-5-6`, adopter scale, prompts that do not mention conventions: 20 new sessions. Stops at $12.
- **Scoring.** `grade.mjs`, as before. Beside each score: whether the tested rule's file loaded, from the InstructionsLoaded record.
- **Reading.** The same mark as last time: the new text ships when `after` is no more than 2 of 20 behind and no task is 3 or more of 5 behind. Every miss is read in its trace for a sentence that the change removed or hid.
- **Limits.** Four tasks touch few of the rules, so this catches a broad loss and not one lost detail. The setups ran hours apart, and `before` ran in another session whose raw output is gone.
