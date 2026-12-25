---
status: accepted
date: 2026-12-16
---

# Trim rule text in small reviewed steps, and keep notes on tool behaviour in the handbook

> The test for dropping a rule ("every model in use follows it without the text") superseded by [0024](0024-keep-claude-code-setup-detail-in-a-skill.md) on 2026-12-16. Retained because the rest stands.
>
> The list of what a step may cut amended by [0031](0031-a-trim-step-may-cut-second-reasons-and-ordinary-advice.md) on 2026-12-25, which adds to it.
>
> The Confirmation's visible `Anchor:` line amended by [0032](0032-keep-a-rules-anchor-in-a-comment-that-a-session-does-not-receive.md) on 2026-12-25: the anchor stays required, as a one-line comment.

## Context and problem statement

[ADR 0016](0016-keep-the-claude-era-choices-measure-rule-volume-ship-phase-2-natively.md) held every cut to rule text until a measurement showed the rule was idle (decision 1), and kept statements about what Claude Code already does in the `Anchor:` lines (decision 3). Measuring has covered a small part of the 143 rules and is slow. The owner's concern is the whole set: rules this long and detailed may not be good practice for current models. A proposal to sort all 143 rules into new forms at once went too far the other way.

## Decision drivers

* Anthropic's guidance favours brief instructions, and says skills written for earlier models are often too prescriptive for Fable 5 (quoted in `research/rule-writing/2026-12-15.md`).
* Rewriting every rule shorter lost details: 60 of 100 against 78 for the full text (`research/ablation/2026-12-15-native-load.md`).
* A rule has to serve every model in use, not only the strongest one.
* About a fifth of the rule text is `Anchor:` and `Receipts:` lines, and some of that only describes tools.

## Considered options

* Keep the hold until each rule is measured.
* Sort and rewrite the whole set at once.
* Trim in small steps, clearest cases first, with each step reviewed against the original.

## Decision outcome

Chosen option: "Trim in small steps", because each step is small enough to check in full and to undo. The owner chose it on 2026-12-16, by ruling and not on a measured gain. It replaces decisions 1 and 3 of ADR 0016. Decisions 2, 4 and 5 stand.

A step may cut:

* text that repeats another sentence in the same file;
* a citation of something the reader's repo does not have;
* a statement of what a tool does or does not do, where a session would act the same without it. Its record moves to the rule's handbook section if it is not there already;
* secondary instructions in a rule that Opus and Sonnet both followed in every run with no rules loaded.

A step keeps every other instruction, and every fact needed to carry one out that a session could not guess. It never drops a rule or its name. Dropping a rule is proposed to the owner separately, and only when every model in use follows it without the text. One model passing is never enough.

Each step gets a reviewer who did not write it and who compares it with the original text.

### Consequences

* Good, because the text gets shorter without betting the whole set on one judgment.
* Good, because the audited notes on tool behaviour survive where maintainers read them and cost a session nothing.
* Bad, because the set shrinks slowly, and some of it may still be longer than it should be.
* Bad, because a reviewer reading text can miss a detail that only a test would show.

### Confirmation

Each step's pull request says what kind of text it cut and what its reviewer found. `npm run check:house` still requires an `Anchor:` line for every rule.

## Pros and cons of the options

### Keep the hold

* Good, because no cut rests on opinion.
* Bad, because it never asks whether the set as a whole is too long.

### Sort and rewrite at once

* Good, because it reaches the target size quickly.
* Bad, because it rests on one reading of 143 rules, and the earlier short rewrite shows what that can lose.

### Trim in small steps

* Good, because a mistake is contained to a few rules.
* Bad, because it takes many rounds.

## More information

The whole-set proposal is pull request #822, closed unmerged. Issue #821 holds a test plan that was put on hold, unrun.
