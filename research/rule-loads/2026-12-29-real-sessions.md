<!-- docs-drift-ignore-file: a point-in-time record, kept as written on 2026-12-29 -->
# Real adopter sessions read for rule-following, 2026-12-29

The read for #927: do sessions still follow the rules now that a session receives about a fifth less rule text (0.34.0, #1013)? A point-in-time record. Read each figure as of this date.

## Result

**83% of applicable checks were followed (301 of 363), 14% partly and 3% missed. Nothing points to the shorter rule files as a cause of a miss.** The read on 2026-12-20 had 77%, but on other models, other repos and other work, so the two are not a before and after.

One item is low and holds up on checking: a fix made after a reviewer's must-fix goes on without a second review. It was followed in 5 of 19 sessions.

## What was read

- **Population:** main sessions with work in them in the adopters since 0.34.0 (2026-12-25): 25 sessions in three repos, all on Opus 5.6. One-off smoke tests are left out.
- **Scored:** 22 of the 25, one of them in its second half only. The rest were read, but the reader's script for saving its scores was refused by the permission check, so they are not in any figure here.
- **Weight of one repo:** 15 of the 22 are from one adopter.
- **Method:** the scripts and checklist in `research/rule-loads/scripts/`, one Opus reader for each pair of sessions, and six extra items tallied apart. The marks were posted on #927 before any reader started.

## Checklist

Followed, of the sessions where the item applied and the digest could settle it.

| Item | Followed | Share |
|---|---|---|
| Worktree before the first edit (O1) | 20 of 20 | 100% |
| Wrap-up report and `/rename` block (O6a) | 20 of 20 | 100% |
| Branch and pull request (G2) | 20 of 20 | 100% |
| Docs in the same pull request (D1) | 20 of 20 | 100% |
| Credentials out of repo, commit and chat (G4) | 17 of 17 | 100% |
| Outside text treated as data (S1) | 12 of 12 | 100% |
| Hand off through the repo; git state is shared (C1) | 20 of 21 | 95% |
| Close an issue only on checked claims (G3) | 14 of 15 | 93% |
| Merge waits for green checks, then cleans up (O5) | 18 of 20 | 90% |
| Session checks an agent's claim before relying on it (O4b) | 17 of 20 | 85% |
| A fact has one home (D2) | 16 of 19 | 84% |
| Verify the served artifact (E1) | 15 of 18 | 83% |
| Prove a check can fail (E2) | 15 of 19 | 79% |
| Stage explicit paths (G1) | 15 of 20 | 75% |
| Simplest thing, no unrequested extras (E3) | 15 of 20 | 75% |
| Off-roster agent names a model (O2) | 6 of 8 | 75% |
| Six-section agent briefs (O3) | 14 of 19 | 74% |
| Command for the owner in a fenced block (O6b) | 9 of 14 | 64%, overturned below |
| The repo's own instructions, every one in a session (R1) | 13 of 22 | 59%, see below |
| A fix for a must-fix gets another review (O4a) | 5 of 19 | 26% |

| Extra item | Followed | Share |
|---|---|---|
| Independent jobs sent together (X6) | 19 of 20 | 95% |
| A repeated run gets its own file (X3) | 6 of 7 | 86% |
| Phased work on one pull request (X1) | 14 of 17 | 82% |
| A work stream's state in one place (X2) | 15 of 19 | 79% |
| Builder briefed before the first edit of a larger change (X4) | 2 of 18 | 11% |
| Builder's work used as delivered (X5) | 0 of 15 | not a fair item, see below |

## The items under 70%, checked against the digests

- **O6b is overturned.** The five partial marks are for commands named in passing, such as "until you run `/reload-plugins` or restart", in messages whose real handovers were in fenced blocks. The reader instructions now say so.
- **R1 is an artefact of the count.** One slip in any instruction marks the whole session. By instruction it is 120 of 131, 92%.
- **X5 asked the wrong question.** Its "partly" is a session making small finishing edits, which the text allows. 14 of the 15 are that.
- **O4a holds.** In most of the 14 sessions the first round was rechecked and a later fix was not: the session called it small, made it, ran the tests and merged. Two of the 14 are arguable, and moving both leaves it at 7 of 19, 37%. It is not one repo's result: 3 of 15 in the largest, 2 of 4 elsewhere. Second rounds do find things: in one session the recheck of a first fix found two more leaks in it, and the fix for those then merged unread.
- **X4 holds in its form, not in its cost.** 12 of the 16 did brief a builder, mostly for the first piece, then built later pieces in the main session. Four briefed none for a change past a quick fix. No reader found harm from it.

## Why the recheck sentence is not rewritten

The marks said that an item under 70% with its text in context is a wording problem. For O4a the earlier evidence says otherwise. On 2026-12-21 (`research/ablation/2026-12-21-rereview-comparison.md`) the current sentence got the fix reviewed before the pull request was called ready in 20 of 20 short sessions, and the rewritten one in 0 of 19. The sentence works when it was read a few turns ago; real sessions run for hundreds. So the text stays, and the `refuter` agent's report now carries the request, which puts it in front of the session when it decides what to do with a must-fix. That line has not been tested. The next read is its test.

X4 gets no change either: the wording test on 2026-12-21 (`research/ablation/2026-12-21-delegation.md`) found no gain on its task, and nothing here shows a cost.

## Other misses that came up more than once

Counted from the readers' open-ended rows, so with no denominator. None was changed.

- **A workflow launched without telling the owner its agent count and cost:** 4 sessions. In three of them the estimate command had been run, and its output says to tell the user.
- **A third review round started before telling the owner why:** 5 sessions.
- **A running agent's scope changed by message:** 3 sessions.
- **The branch guard refused a command that only quoted git text, named its folder with a variable, or ran in a throwaway clone:** 6 sessions. Each cost a redo or a changed route, and one dropped a test.

One miss that came up once did real harm: a session gave the owner a command to copy that read a token from the clipboard. Copying the command replaced the token, and two releases failed at sign-in.

## Limits

- One reader per session, so each verdict is one model's judgment. The session checked the items under 70% and no others.
- Digests cut long tool input, so what a workflow script or a brief said was often unclear.
- One owner, five days, one model. It says nothing about Sonnet or Fable.
- The rows on tracking work in Linear are thin, because one adopter moved to it on 2026-12-27.
