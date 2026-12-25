---
status: accepted
date: 2026-12-25
---

# Keep a rule's anchor in a comment that a session does not receive

## Context and problem statement

A Claude Code session gets the whole text of a rule file when it touches a file the rule covers. Of the 20,491 words in the shipped rule files, 3,226 were `Anchor:` lines, which say what enforces each rule. Each file also closed with a `## Don't` section that mostly repeated the rules above it. [ADR 0022](0022-trim-rule-text-in-small-reviewed-steps.md) already let a step cut anchor text that only describes a tool. Checks, maintainers and other agents still use the anchors. Where should they live so that a session does not pay for them?

## Decision drivers

* A session keeps every instruction it had.
* The docs check still finds an anchor that names a file which does not exist.
* A person who opens the file, and an agent other than Claude Code, still sees what enforces a rule.

## Considered options

* Keep the anchors as visible lines.
* Move them to the handbook.
* Put each in a one-line comment at the end of its section.

## Decision outcome

Chosen option: "a one-line comment", because Claude Code drops an HTML comment that starts at the left margin before the text reaches the session, and the file keeps it for everyone else.

* Every `## ` section ends with `<!-- Anchor: ... -->`, unindented and alone on its line. The first line of the file is a comment too, and it names the handbook chapter.
* What a session must do and could read only in an anchor or in a `## Don't` section moved into the rule it belongs to. A line that describes what enforces the rule moves as a description ("Enforced by ..."), in its old words.
* The `## Don't` sections are gone. They had no rule name, so this is not the breaking class of [ADR 0011](0011-rule-content-changes-are-minor.md).
* The checker fails a visible `Anchor:` line, an indented anchor comment, which a session can still receive, and a comment that starts a line and closes further down, which hides everything between. It also fails a house rule file with no `## ` heading, since it would check nothing in one.
* The docs check reads the text of an anchor comment as it read the visible line. It still skips other comments, except one that opens after text and runs on to later lines, which a session receives too.
* Co-load counts the whole file, comments included, because other agents receive them.
* The lines of the `AGENTS.md` block that only other agents need are comments too, under a visible line that tells those agents to follow them. Without that line Antigravity ignored such a comment. That was tested with a code word in a small file, not with the rendered block.

Claude Code documents the stripping for `CLAUDE.md` only. For a rule file and an imported `AGENTS.md` it rests on a test on 2.1.358, recorded in `research/token-cost/2026-12-25-where-context-goes.md`. If a release stopped it, a session would pay for the comments again and lose nothing.

### Consequences

* Good, because the rule text a session receives goes from 20,401 words to 16,447, with no rule removed or renamed. Both leave out comments; the 20,491 above include the one at the top of each file.
* Good, because what enforces a rule can be written out in full without costing a session anything.
* Good, because a Claude Code session in this repo receives 6,099 bytes of the `AGENTS.md` block instead of 7,690.
* Bad, because moving text out of an anchor is where mistakes come from. Turned into an order, a description asked for something wrong or far too broad in a dozen places, and readers found them, not a check. Eight went back to their old words.
* Bad, because the length of a rule file no longer shows what a session pays. `scripts/check-shipped-words.mjs` counts the words without the comments.

### Confirmation

`tests/check/shape.test.mjs` covers the form, and `tests/check/drift.test.mjs` covers the paths an anchor names. Readers who had not written the text compared every file with its original in three rounds. `bash research/token-cost/scripts/comment-probe.sh` tests the stripping again, and the skill for a Claude Code release says when to run it.

## Pros and cons of the options

### Keep visible lines

* Good, because nothing changes.
* Bad, because every session pays for text that a check or a maintainer needs.

### Move them to the handbook

* Good, because the rule file is shorter for every reader.
* Bad, because the anchor leaves the rule it belongs to, and the checker could no longer require one for each rule.

### One-line comments

* Good, because the anchor stays beside its rule and a Claude Code session does not pay for it.
* Bad, because it depends on behaviour that is tested but not documented for rule files.

## More information

Amends the confirmation of [ADR 0022](0022-trim-rule-text-in-small-reviewed-steps.md), which required a visible `Anchor:` line for every rule, and the form of the block in [ADR 0015](0015-other-agents-get-an-agents-md-block.md). The rule names stay visible in the block, as [ADR 0030](0030-list-each-rule-name-once-where-claude-md-imports-agents-md.md) needs.
