---
status: accepted
date: 2026-12-25
---

# A trim step may cut second reasons and ordinary advice

> Amends [0022](0022-trim-rule-text-in-small-reviewed-steps.md): its list of what a step may cut. The rest stands, the independent comparison with the original included.

## Context and problem statement

The owner asked for the rules to be trimmed as far as is safe. ADR 0022 lets a step cut repeats, dead citations and notes on what a tool does. Most of what was left to cut was reasons: a second one for the same instruction, or one a reader would supply.

## Decision outcome

A step may also cut:

* a reason a session does not need in order to follow the instruction or to judge an exception to it;
* a piece of ordinary craft advice, named in the changelog.

A sentence that looks like a reason but says who must act, or when, is an instruction and stays.

### Consequences

* Good, because the rules went from 24,037 words to 20,491 with no rule removed or renamed.
* Bad, because the line between a reason and an instruction is a judgment. Two instructions were cut as reasons, and the independent readers caught them.

### Confirmation

Each pass had a reader who did not write it, and `research/ablation/2026-12-25-trimmed-rules.md` compares the shipped text with the text before the two deeper passes.
