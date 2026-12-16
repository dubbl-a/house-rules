---
status: accepted
date: 2026-12-16
---

# Sort rules by what they need instead of measuring each one before a cut

## Context and problem statement

[ADR 0016](0016-keep-the-claude-era-choices-measure-rule-volume-ship-phase-2-natively.md), decision 1, held every cut to rule text until a measurement showed the rule was idle. Measuring went rule by rule and answered small questions. The owner's concern is the whole: a rule set this long and detailed may not be good practice for current models.

## Decision drivers

* Anthropic's guidance favours brief instructions, and says skills written for earlier models are often too prescriptive for Fable 5 (quoted in `research/rule-writing/2026-12-15.md`).
* The always-loaded list of rule names did most of the work in our tests: 20 to 41 of 50 on Opus 5.5 and 14 to 40 on Sonnet 5.5. On tasks aimed at fine detail, full text scored 78 of 100 against 74 with no rules (`research/ablation/2026-12-15-native-load.md`).
* Rewriting the rules to keep every instruction cut only 22% of the words (issue #821), so trimming does not reach the concern.
* A rule must keep serving every model in use, not only the strongest one.

## Considered options

* Keep measuring each rule before any cut.
* Trim the background and keep every instruction.
* Sort each rule by what it needs: one line, a short rule, a hook or check, or a skill or script.

## Decision outcome

Chosen option: "Sort each rule by what it needs", because it addresses the size of the set and still leaves every model a reminder of every rule. The owner approved it on 2026-12-16, by ruling and not on a measured gain.

It replaces decision 1 of ADR 0016. Decisions 2 to 5 stand. Two limits stay:

* The owner reviews the sorted table before any rule text changes.
* Dropping a rule entirely, its line included, is proposed only when every model in use follows it without the text. One model passing is never enough.

### Consequences

* Good, because a session reads far less, and what it reads is what it could not have guessed.
* Good, because what must hold moves to something that enforces it.
* Bad, because a detail that mattered can be lost, and no test of each rule will catch it first.
* Bad, because the shape check, the docs rule on rule format, and some rule names have to change, which is breaking under [ADR 0011](0011-rule-content-changes-are-minor.md) where a name changes.

### Confirmation

The table is `research/rule-organization/2026-12-16-sorting.md`. Each later change to rule text cites its row.

## Pros and cons of the options

### Keep measuring each rule

* Good, because no cut rests on opinion.
* Bad, because it is slow and never asks whether the set as a whole is too large.

### Trim the background only

* Good, because no instruction is lost.
* Bad, because most of the length remains, and its review still found lost and changed instructions in 9 of 13 files.

### Sort by need

* Good, because each rule gets the delivery that suits it.
* Bad, because the sorting is judgment.

## More information

Issue #821 holds the test plan that was put on hold, unrun, in favour of this.
