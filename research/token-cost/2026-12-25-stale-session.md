# Three ways back into a stale session (2026-12-25)

Research note for #898. It holds the measurements behind the compaction sentence in the sessions rule and in the messages of `plugins/house/hooks/resume-cost.mjs` and `plugins/house/hooks/idle-cache-hold.mjs`.

## Question

The rule and both hooks advised against `/compact` after an idle gap, because it "would pay the same rewrite first". That compares a cold compaction with a warm one. Someone who has decided to go back to a stale session chooses between a cold compaction, a plain resume and a fresh start from a handoff. What does each cost, and what does each lose?

## Short answer

- **A cold `/compact` cost about half of what a plain resume did, and did not pay the same rewrite.** $0.87 and $0.90, against $1.70 and $1.73 for the first message of a plain resume. The compaction request sends the history as uncached input, at the base price. A plain resume writes it to the one-hour cache, at twice the base price.
- **There is no break-even turn to wait for.** Compaction plus the first question came to $1.16 and $1.20, already under the plain resume's first message. After that a turn cost about $0.018 instead of $0.055.
- **It loses some detail.** Plain resume answered 10 of 10 questions in both sessions, the compacted session 8 and 9.
- **A handoff written from the transcript file was cheapest and lost the most.** About $0.45 in all, with 8 of 10 in both sessions.
- Compacting while the cache is warm is still better: at the read price the same request would be about $0.12 to $0.14 (derived, not run).

## Method

Two finished sessions of this repo, on Opus 5.6 at medium effort: S1 at about 216,000 tokens and S2 at about 221,000, neither compacted, idle for more than three days and more than one day. Claude Code 2.1.358, headless, in plan mode, no connected servers, `DISABLE_AUTO_COMPACT=1`. The three arms of each session ran at the same time:

- **A, plain resume:** a fork of the session, ten questions in one prompt, then three short follow-ups.
- **B, cold compaction:** a fork, `/compact` as the first prompt, then the same four prompts.
- **C, handoff:** Sonnet 5.6 wrote a handoff of under 1,000 words from a digest of the transcript file (user and assistant text, tool names, no tool output). A fresh session got that text and the same four prompts.

The ten questions per session were drafted by Sonnet 5.6 from the same digest and checked against it before any arm ran: four on decisions and their reasons, three on state left open, three on exact values. The session that wrote this note graded the answers against the key. Prompts asked for no tool call, and no arm made one. Reproduce with `scripts/stale_digest.py` and `scripts/stale_return.py`.

Two checks:

- **Cold start.** The first request of arms A and B read 23,239 tokens from the cache in both sessions. The two sessions share no history, so that is the shared system prefix, and neither arm read the other's history.
- **No stray compaction.** Only arm B holds a compaction, one in each session.

## Results

Tokens and cost per request, as differences of the running totals in each saved result. Every figure equals the token counts at list price. Nothing was written to the five-minute cache.

S1:

| Request | Uncached input | Cache write (1 h) | Cache read | Output | Cost | Arm so far |
|---|---|---|---|---|---|---|
| A, questions | 2 | 210,620 | 23,239 | 586 | $1.701 | $1.701 |
| A, follow-up 1 | 4 | 605 | 233,859 | 127 | $0.054 | $1.756 |
| A, follow-up 2 | 4 | 151 | 234,464 | 121 | $0.051 | $1.806 |
| A, follow-up 3 | 4 | 146 | 234,615 | 326 | $0.055 | $1.861 |
| B, `/compact` | 195,937 | 0 | 23,239 | 3,955 | $0.867 | $0.867 |
| B, questions | 2 | 33,822 | 14,359 | 898 | $0.291 | $1.159 |
| B, follow-up 1 | 2 | 1,290 | 48,181 | 226 | $0.024 | $1.183 |
| B, follow-up 2 | 4 | 248 | 49,471 | 114 | $0.014 | $1.198 |
| B, follow-up 3 | 4 | 139 | 49,719 | 217 | $0.015 | $1.213 |
| C, questions | 2 | 32,465 | 12,022 | 841 | $0.279 | $0.279 |
| C, follow-up 1 | 4 | 860 | 44,487 | 98 | $0.018 | $0.297 |
| C, follow-up 2 | 4 | 122 | 45,347 | 113 | $0.012 | $0.309 |
| C, follow-up 3 | 4 | 138 | 45,469 | 134 | $0.013 | $0.322 |

S2:

| Request | Uncached input | Cache write (1 h) | Cache read | Output | Cost | Arm so far |
|---|---|---|---|---|---|---|
| A, questions | 2 | 213,996 | 23,239 | 402 | $1.725 | $1.725 |
| A, follow-up 1 | 4 | 421 | 237,235 | 130 | $0.053 | $1.778 |
| A, follow-up 2 | 4 | 154 | 237,656 | 372 | $0.056 | $1.834 |
| A, follow-up 3 | 4 | 397 | 237,810 | 412 | $0.059 | $1.893 |
| B, `/compact` | 200,999 | 0 | 23,239 | 4,622 | $0.901 | $0.901 |
| B, questions | 2 | 36,027 | 14,359 | 584 | $0.303 | $1.204 |
| B, follow-up 1 | 4 | 603 | 50,386 | 115 | $0.017 | $1.221 |
| B, follow-up 2 | 4 | 139 | 50,989 | 150 | $0.014 | $1.235 |
| B, follow-up 3 | 4 | 175 | 51,128 | 408 | $0.020 | $1.255 |
| C, questions | 2 | 32,268 | 12,022 | 572 | $0.272 | $0.272 |
| C, follow-up 1 | 4 | 591 | 44,290 | 147 | $0.017 | $0.289 |
| C, follow-up 2 | 4 | 171 | 44,881 | 119 | $0.013 | $0.301 |
| C, follow-up 3 | 4 | 144 | 45,052 | 322 | $0.017 | $0.318 |

Arm C leaves out writing the handoff, about $0.13 a session at a cold cache. The run itself recorded $0.025 and $0.020, because a failed first try had left the digest in the cache.

| Arm | S1 score | S2 score | Missed |
|---|---|---|---|
| A, plain resume | 10 of 10 | 10 of 10 | nothing |
| B, cold `/compact` | 8 of 10 | 9 of 10 | S1: the reason for one decision, one figure. S2: one figure |
| C, handoff | 8 of 10 | 8 of 10 | S1: the reason for one decision, one figure. S2: the reason for one decision, one figure |

Every miss was reported as not in the history. No arm gave a wrong answer. In S1, arms B and C gave one version number as probable, and it was right. Every question on open state was answered in every arm, though arm C in S2 gave one of them hedged and was marked right.

**Break-even.** Plain resume cost more than either other arm from the first question on. Each later turn widened the gap by about $0.04.

## Why

Anthropic's caching page says so for the compaction half: after a break longer than the cache lifetime, "the summarization request reprocesses that history as uncached input" (https://code.claude.com/docs/en/prompt-caching, read 2026-12-25). Uncached input is 1 times the base price, a one-hour cache write 2 times and a five-minute write 1.25 times.

So on the five-minute cache the advantage is smaller. At its write price the same tokens come to $1.07 and $1.08 for the plain first message, against $1.06 and $1.10 for compaction and the first question together. The two are then level at the first question, and compaction is ahead from the second. Derived, not run.

## What this changed

The rule and both hook messages now say to run `/compact` first when only the gist of the history is needed, and that it loses some exact details. Starting fresh from a handoff stays the first advice.

## What it does not show

- Two sessions, one repo, one model, one run per arm. A one-question difference in score is noise.
- Both sessions had finished their work. One stopped in the middle of a hard problem may lose more to a summary.
- The questions came from the digest, so none asks for something only a tool output held. That favours arm C, whose handoff came from the same digest, and hides what B and C lose there.
- Three short follow-ups without tool calls. Real work reads files again after a compaction or a fresh start, and that cost is not here.
- The hooks speak up from $5, which on this model and the one-hour cache is a session about three times as large. Whether a summary of that keeps as much was not tested.
- The return path for a session with no handoff, which #898 also asks about, was not built. Arm C shows only that a cheap one is possible.

The trial cost $6.96 as recorded, and an estimated $0.50 more for the failed first draft run, whose output was lost.
