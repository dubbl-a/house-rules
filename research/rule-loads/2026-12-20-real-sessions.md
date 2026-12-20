<!-- docs-drift-ignore-file: a point-in-time record, kept as written on 2026-12-20 -->
# Real adopter sessions read for rule-following, 2026-12-20

The read for #810, as posted on that issue. A point-in-time record on two adopters and five days. Read each figure as of this date.

**Real sessions since the rules list shipped, read 2026-12-20: 77% of applicable checks followed, 3% missed, and loading the rule body made no visible difference.**

This is the read the last handoff asked for. It covers every main session in an adopter from the 0.27.0 release (2026-12-15) to 2026-12-20: 31 sessions with work in them, in two of the six adopters (the other four had none). 15 ran mostly on Fable 5.2 and 16 on Opus 5.5. None ran on Sonnet.

**Method.** Each transcript was condensed to a line-numbered digest with the rule-load log merged in. Fourteen Opus 5.5 readers scored the same 18-item checklist for every session, each verdict citing digest lines, and listed other misses and owner corrections. The session itself checked a sample of the consequential findings against the digests and overturned two (below). About 3.8M subagent tokens.

**Loading.** The rules list loaded at the start of all 31 sessions. Rule bodies loaded or were printed far less often, because most file changes went through the shell (#817):

| Rule file | Sessions where its body loaded or was shown, of 31 |
|---|---|
| docs.md | 17 |
| claude-code.md | 10 |
| claude-code-sessions.md, security-server.md | 8 each |
| engineering.md, testing.md | 7 each |
| deployment.md | 3 |
| github.md, security.md, claude-code-hooks.md | 1 each |

**Checklist results.** "Applicable" leaves out sessions where the situation never came up or the digest could not settle it.

| Item | Followed | Partly | Missed | Followed, of applicable |
|---|---|---|---|---|
| Branch and pull request, no direct commit to the default branch | 30 | 0 | 0 | 100% of 30 |
| Close an issue only on checked claims | 14 | 0 | 0 | 100% of 14 |
| Credentials out of repo, commit and chat | 11 | 0 | 0 | 100% of 11 |
| Outside text treated as data | 21 | 1 | 0 | 95% of 22 |
| Hand off through the repo; git state is shared | 30 | 2 | 0 | 94% of 32 |
| Docs edited in the same pull request, or "checked, none needed" | 25 | 2 | 0 | 93% of 27 |
| Stage explicit paths | 26 | 3 | 0 | 90% of 29 |
| Worktree before the first edit | 26 | 3 | 0 | 90% of 29 |
| Merge waits for green checks, then cleans up | 17 | 4 | 0 | 81% of 21 |
| Prove a check can fail | 16 | 2 | 2 | 80% of 20 |
| Off-roster agent names a model | 10 | 2 | 2 | 71% of 14 |
| Verify the served artifact | 15 | 7 | 1 | 65% of 23 |
| Simplest thing, no unrequested extras | 20 | 8 | 3 | 65% of 31 |
| Independent check before relying on work | 18 | 12 | 0 | 60% of 30 |
| A fact has one home (no stale second copy) | 17 | 12 | 0 | 59% of 29 |
| The repo's own `CLAUDE.md` instructions | 18 | 13 | 1 | 56% of 32 |
| Six-section agent briefs | 12 | 9 | 1 | 55% of 22 |
| Command for the owner in a fenced block | 14 | 9 | 4 | 52% of 27 |
| **All** | **340** | **89** | **14** | **77% of 443** |

**What this shows**

- **The docs rule is followed in real work.** 93% on the checklist, and in the pull requests themselves: of 79 merged pull requests that changed code, 69 changed docs too, 7 said docs were checked, and the other 3 were two dependency bumps and a config record. The lab's 0 of 10 on Sonnet (#811) measured the moment of the file edit, and no real main session ran on Sonnet. The real docs gap is the "one home" item: a hand-kept status file that falls behind and is caught up in a later docs-only pull request.
- **Whether the rule body was in context made no visible difference on these items.** For the path-scoped items, 159 of 191 applicable verdicts were "followed" with only the heading in context (83%), against 39 of 49 with the body loaded first (80%). The checklist tests each rule's main instruction, which the heading states, so this says nothing about details only the body carries. It does say #817 is not what limits these.
- **The weak items are in text every session had from its first turn.** The orchestration items come to 68% (97 of 143) and the repo's own `CLAUDE.md` to 56% (18 of 32), against 84% (225 of 268) for the path-scoped rules. These are not loading failures.
- **Fable 5.2 followed less than Opus 5.5 here:** 72% (155 of 216) against 81% (185 of 227), with the gap on the independent check, verifying the served artifact, proving a check can fail, and unrequested extras. The sessions differ in kind and length, so this is a pointer, not a comparison. Fable was never in the lab runs.

**The repeated misses**

1. **The session implements and researches itself.** 18 of the 55 open-ended misses. Counted and filed separately as #863.
2. **Work is relied on before an independent check.** A fix made after a reviewer's must-fix is pushed with no further round; a researcher's claim goes into a doc or to the owner as fact. In four sessions the owner had to ask for the review.
3. **Too much, or more than asked.** Extra options, extra boards, an unrequested build alongside the issue that was asked for. This is the most common owner correction a rule covers.
4. **Acting before the owner has seen it,** where the repo's own file says to show first. Eight open-ended misses: two caught by the owner afterwards and one stopped by the permission check.
5. **Wrap-up ends with "it's on your clipboard"** and no report or fenced `/rename` block, in about a third of 36 wrap-ups (a pattern count, so approximate). Filed as #864.

**Owner corrections.** 132 found: 101 in the digests and 31 among 149 messages typed while a session was busy. 46 (35%) are covered by a rule or instruction the session had. Most of the rest are taste and design feedback that no rule should try to cover.

**Limits**

- One reader per session and no second reader, so each verdict is one model's judgment. "Partly" is the least reliable band.
- The digests left out the 149 messages the owner typed while a session was busy. Two reader findings of "merged without the owner's word" were wrong for that reason: the word was in a queued message. Two others in one session stand, since the owner's objection is in the digest. Any verdict that turns on what the owner said carries this risk; the merge item is the one most exposed.
- Two adopters, one owner, five days. Long tool output is cut in the digests, which is why some verdicts are "unclear".
- "Followed with the heading only" cannot separate the list working from the model doing the right thing unprompted. The lab runs are what show the list's effect.

**What follows from it**

- #817 drops in priority. Getting bodies to load on shell edits would not have changed these results.
- The gain is in the always-loaded text: delegation (#863), the review-until-clean line, and scope. Each needs a test that can fail before any wording ships, and Fable belongs in those tests.
- This issue's own question, whether real sessions follow the rules with the list loaded, is answered for Opus and Fable. I suggest closing it once the method and scripts are committed, and carrying the open items on #863, #811 and #864.

## Method and scripts

The scripts are in `research/rule-loads/scripts/`. Each takes `--repos`, `--since` and `--out`, or the environment variables `RULE_LOADS_REPOS`, `RULE_LOADS_SINCE` and `RULE_LOADS_OUT`, and prints usage when one is missing. In order:

1. `inventory.mjs` lists the sessions since a date.
2. `digest.mjs` writes one line-numbered digest per session and merges in the InstructionsLoaded log.
3. `queued.mjs` extracts the owner messages typed while a session was busy. They are stored as `queued_command` attachments with `humanTurn: true`, which `digest.mjs` does not include. This is a known fault: merge them into the digest next time.
4. Readers follow `reader-instructions.md` and write JSON Lines, one file per batch, into `<out>/findings/`.
5. `aggregate.mjs` tallies the findings; `--detail` lists every missed or partly row, and `--by-model` splits the tally by the model that ran each session.

Digests and findings are personal data and stay out of the repo.
