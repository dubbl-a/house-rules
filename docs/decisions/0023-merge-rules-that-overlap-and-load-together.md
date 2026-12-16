---
status: accepted
date: 2026-12-16
---

# Merge rules that overlap and load together

## Context and problem statement

[ADR 0022](0022-trim-rule-text-in-small-reviewed-steps.md) allows small cuts to rule text and never drops a rule or its name. Those cuts took the rules from 30,046 words to 26,501 and left all 143 in place. The last pass found about 110 words, so sentence cuts are spent. The list of rule names loads in every session, so the number of rules is a cost of its own. How can the number go down without losing an instruction?

## Decision drivers

* A rule has to serve every model in use, so no instruction leaves on the strength of one model.
* The rule name is what reaches most sessions (`research/ablation/2026-12-15-native-load.md`).
* A rule reaches a session when a file it lists is opened, so moving text to another rule file can stop it loading.

## Considered options

* Leave 143 rules and stop.
* Merge rules that overlap and load on the same files.
* Merge every overlapping pair, across files too.

## Decision outcome

Chosen option: "Merge rules that overlap and load on the same files". The owner approved five merges on 2026-12-16, which take 143 rules to 136. They are listed in `CHANGELOG.md` and argued in `research/rule-organization/2026-12-16-consolidation.md`.

A merge has to meet all of these:

* every instruction in each rule is in the merged one; only what they say twice goes;
* the merged rule loads on every file each of them loaded on, in every adopter;
* the merged name carries the cue of each rule it replaces;
* a reviewer who did not write it compares it with the originals, sentence by sentence.

This adds to ADR 0022 and does not replace it. Dropping an instruction still needs proof that holds for every model in use, or a check that blocks the mistake.

### Consequences

* Good, because overlapping rules are read once, in one place, with nothing lost.
* Neutral, because the saving in words is small: the rules go from 26,501 to 26,369, and this repo's always-loaded list from 1,350 to 1,324. Keeping every instruction and every cue keeps most of the words.
* Bad, because renamed headings are the breaking class under [ADR 0011](0011-rule-content-changes-are-minor.md), so these wait for a release the owner approves by name.
* Bad, because a longer name is harder to take in. Whether sessions follow a merged name as well as two short ones has not been tested.

## Pros and cons of the options

### Leave 143 rules

* Good, because nothing can be lost.
* Bad, because every session keeps paying for names that overlap.

### Merge on the same files

* Good, because the text reaches the same sessions as before.
* Bad, because it only removes a few rules.

### Merge across files too

* Good, because it would remove five more.
* Bad, because review found that several adopters would stop loading instructions on files they guide today.
