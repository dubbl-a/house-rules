# Where the context goes, and which parts house can cut (2026-12-25)

Research note. It holds the measurements behind [ADR 0032](../../docs/decisions/0032-keep-a-rules-anchor-in-a-comment-that-a-session-does-not-receive.md) and the lean deep-research agents, the options turned down, and what stays open. It follows `2026-10-20.md` and `2026-11-08.md`.

## Short answer

- **Deep-research agents were the largest single cost, and needed none of the text they got.** In eleven days the seven adopters started 2,409 workflow agents, nearly all from the deep-research fork, against 94 main sessions and 385 subagents. They received 47.0 MB of the 64.3 MB of instruction text handed out at start. They search the web and judge claims, so a pull request of its own runs them as an agent type with four tools and no instruction files.
- **A sixth of the rule text described what enforces a rule.** 3,226 of 20,491 words were `Anchor:` lines. Claude Code drops a comment that starts at the left margin, so an anchor in a comment costs a session nothing and stays there for the checks, for maintainers and for other agents.
- **A quarter of the block house writes into `AGENTS.md` is for other agents.** 22% to 30%, depending on the adopter. The same treatment fits it.
- **Little else that house controls is worth cutting.** The descriptions of all its skills and agents come to 3.2 kB. The text that loads most on demand, the wrap-up skill, is about 8% of what a wrap-up costs.
- **Most of what a session starts with is not house text.** In the adopters' main sessions since 2026-12-20, the medians were 53.9 kB of names of tools that can be loaded, 30.3 kB of skill list and 21.6 kB of instructions from connected servers, against 25.6 kB of instruction files. One connector that no session there had called in 30 days took 17 kB of that. Turning off what a repo never uses saves more than any further cut here, and only the owner of a setup can do it. Turning off three unused services and a duplicate cut one adopter's start by 18% (measured below).

## How this was measured

Transcripts on one machine, one user's setup, from 2026-12-15 to 2026-12-25, in the seven adopters. Claude Code records the text it hands to a session, so these are bytes received and not file sizes. Reproduce with:

    PROJECT_GLOB='<project folder pattern>,<another>' python3 -I research/token-cost/scripts/instructions.py --since 2026-12-15

| Kind of session | Count | Instruction text at start | Median per start | Loaded later, by path |
|---|---|---|---|---|
| Main | 94 | 6.1 MB | 25.6 kB | 3.8 MB |
| Subagent | 385 | 11.2 MB | 26.2 kB | 3.0 MB |
| Workflow agent | 2,409 | 47.0 MB | 15.7 kB | none |

Start text of a main session, by file: `AGENTS.md` 33%, the list of rule names 24%, the memory index 17%, `CLAUDE.md` 15%, the user's own `CLAUDE.md` 11%. The three lists in the short answer come from the `deferred_tools_delta`, `skill_listing` and `mcp_instructions_delta` records of the same transcripts, the first of each in a session.

Of the house rules that load later, `docs.md` is the largest at 1.8 MB in 137 loads, then `claude-code-sessions.md`, `engineering.md` and `testing.md`.

## Deep-research agents

In the same window, here and in the adopters, 2,058 workflow agents ran as the default agent type. Their first request had a median of 46,152 tokens, and the whole group cost $268 at list price. The medians of what filled it:

| Part | Median size |
|---|---|
| Tool definitions | 53.2 kB |
| Skill list | 30.3 kB |
| Names of tools that can be loaded | 19.7 kB |
| Instruction and memory files | 15.7 kB |
| Instructions of connected servers | 15.6 kB |

One run had used a plugin agent for three of its five stages. Its first request had a median of 26,703 tokens, all 476 agents answered, and all 432 votes checked a source.

A plugin agent with WebSearch, WebFetch, Read and Grep and `omitClaudeMd: true` started at 5,337 tokens in a headless probe; the same agent with instruction files started at 7,354. What it still receives, read from a transcript of an agent started with the Agent tool on 2.1.358: the environment text, the launching folder's path and, in a git repo, the branch, the names of changed files and recent commit subjects. It received no instruction file, no memory index and no text of the conversation.

A small live run of the fork followed on 2026-12-25, in a throwaway repo and held to four sources and four claims. It started 19 agents of that type and all of them answered. Their first request had a median of 6,052 tokens, and an agent cost $0.055 at list price, against a mean of $0.12 for all workflow agents on this account. A code word in the repo's `CLAUDE.md` and one in the chat reached none of them. From its second request on, every agent also carried the instructions of all 14 connected servers, 17 kB, though it could not use their tools. That text names the connected accounts.

A run at standard depth followed the same day, on a real question, from an empty folder and with no connected server. All 79 agents answered, their first request had a median of 7,413 tokens, an agent cost $0.078, and all 54 votes had checked a source. The report was scored against 27 facts written down beforehand: 17 right, 3 partly right, none wrong, 7 missing. Four of the missing ones had been found and left unchecked (#1010). This is one question, scored by the session that asked it, so it shows that the lean agents work at full size and not that they do better than the default type.

## Turning off connected services

The owner then turned off three connectors that no session on the machine had called in 60 days, and a plugin that offered the same service as another connector. One headless Haiku 5.5 session each in one adopter, on 2.1.358, counting all input tokens of the first request:

| Setup | Tokens | Tools listed |
|---|---|---|
| Everything connected | 76,142 | 1,234 |
| Without the three unused connectors | 65,475 | 777 |
| Without the duplicate plugin as well | 62,324 | 628 |
| No connected service at all | 42,746 | 25 |

So connected services were 44% of the start. The names of their tools came to 51.4 kB before and 24.5 kB after; the largest service alone listed 333 of them, 15.0 kB.

- **How to turn one off.** An entry with only the server's name in `permissions.deny`, such as `mcp__<server>`, keeps its tools from being listed. The service stays connected on the account, so other uses of it, such as a scheduled cloud task, keep working.
- **How to measure it.** For about a cent, in the repo: `claude -p "Reply with the single word ok. Use no tools." --model claude-haiku-5-5 --output-format stream-json --verbose --max-turns 1`, then add the input, cache-creation and cache-read tokens of the result. `--disallowedTools "mcp__<server>"` tries a removal without changing a setting.
- **Compare only runs with the same services connected.** The `init` event gives each one's status. A first baseline read 75,178 because two services were still connecting, which hid part of the saving.

## What Claude Code does with a comment

Tested on 2.1.358, on a rule file with `paths:` and on an `AGENTS.md` that `CLAUDE.md` imports. Both behave the same.

| Comment | What the session receives |
|---|---|
| Starts at the left margin and closes on its line: under a paragraph, under a list, after a blank line, with `<x>` or `--` inside | Nothing |
| Starts at the left margin and closes on a later line | Nothing, and nothing of a heading inside it |
| Indented by two or three spaces, after a blank line and outside a list | Nothing |
| Two on a line that starts with one | Nothing, and the text between them arrives |
| Indented, right under a paragraph or inside a list item | The comment |
| Is itself a list item, sits in a quote, or stands on a line that starts with text | The comment |
| Inside a code fence | The comment |
| Never closes | The comment and what follows it |
| Opens in the middle of a line and does not close there | The line and what follows it |

The Claude Code docs describe this for `CLAUDE.md` only. Someone else's test of 22 placements on 2.1.336 found the same in an imported file, in rule files and in `CLAUDE.local.md` (https://github.com/fn-danko/danko-plugins-claude/issues/1). With this repo's rendered `AGENTS.md`, a session received 8,775 of its 10,756 bytes: no comment, and all 81 rule names. `bash research/token-cost/scripts/comment-probe.sh` repeats the two cases house relies on, for about a cent. Run it when a release changes how instruction files load.

**Other agents read the raw file.** Asked for a code word that stood only in a comment, Codex gave it, one run of one. Antigravity did not. With one visible line saying that the comments are instructions to it, Antigravity followed them in two runs of two. So text for other agents may stand in a comment only under a visible line that says so.

## What three rounds of review found

An anchor sometimes held an instruction that stood nowhere else, so each one was read and such parts moved into the visible text. That is where nearly all the mistakes came from. "The test is a request per route" describes a check. Rewritten as an order, it told a session to do something wrong or far too broad: cover the whole repo with tests, call a deleting route without credentials, or run a library file as a command, which checks nothing and exits 0.

The first round of readers found five such lines, the second four and the third three, most of them in sentences that had just been corrected. Adding detail to repair a sentence kept producing the next fault. Eight lines went back to their old words, as descriptions that open "Enforced by". The lesson for the next trim: move a description, and do not turn it into an order.

## From outside

Read on 2026-12-25. Each was checked against its page a second time, and the first wording of three of the four was too strong.

- **How an instruction is worded.** Conditional wording was followed less often than a direct instruction wherever wording made a difference. Prohibitions did worse in two of four model setups. Adding a reason had no effect overall, helped one open model and hurt `claude-sonnet-5` (71.6% to 49.4%). 86 tasks, three repetitions. https://arxiv.org/abs/2611.04367
- **Shorter skills.** Restructuring 600 skills cut their bodies by 39% of tokens, with slightly higher quality on average (0.742 against 0.722). 14% of them got worse, and the authors put 4.7% down to the cut itself. The models were open ones, so the size of the effect may not carry over. https://arxiv.org/abs/2603.29919
- **Compaction loses rules.** Rules that were not in the preserved system message were broken in 30% of cases after compaction, from none before it, with large differences between models. https://arxiv.org/abs/2606.22528
- **Anthropic's own advice.** "Target under 200 lines per CLAUDE.md file", and block-level comments in `CLAUDE.md` are stripped before the text reaches Claude. The page says nothing on comments in rule files or imported files. https://code.claude.com/docs/en/memory

## Turned down

- **Shorter skill and agent descriptions.** 3.2 kB in total, and a description decides whether a skill is found.
- **Another trim of `/house-rules:wrap-up`.** It is the largest house text that loads on demand: 4.2 MB in 150 loads, here and in the adopters. In the same window 143 wrap-ups cost $150 at list price, a median of $0.68, and the skill's text was about 8% of that. The rest is mostly the session's own context, a median of 246,000 tokens at its largest, read again on each of about five requests.
- **Counting co-load without comments.** Other agents receive the whole file.
- **Hiding text for other agents without a visible line.** Antigravity ignored it.
- **Loading a rule on fewer files, or splitting `engineering.md`.** Rules titled for one kind of file often hold a sentence that guides another, so a narrower path loses it (`research/rule-organization/2026-12-14.md`).
- **Rewriting every rule much shorter in one go.** 60 of 100 on the detail tasks against 78 for the full text (`research/ablation/2026-12-15-native-load.md`).
- **A pointer in place of the list of rule names.** 36 of 50 on Opus and 23 on Sonnet (`research/ablation/2026-12-15-native-load.md`).
- **Falling back to the default agent type** in the deep-research fork when the lean type is missing. A run would then cost four times as much without a word.

## Open

- The rendered block on Codex and on Antigravity (#1016). The tests above used a code word in a small file.
- An outside review of the rule text, the code and the design by a second model. A usage limit cut it off on 2026-12-25 before it answered, and the owner put it off, because the text left to cut is small beside what connected services cost. Three statements still stand in two rule files each: paired controls (`engineering.md`, `testing.md`), what belongs in auto memory (`claude-code.md`, `docs.md`), and that `/security-review` blocks nothing (`security.md`, `security-server.md`). The last two pairs load together on some files. Each is a sentence or two, so merging them would save a few dozen words.
- Whether a session that only ever receives the comment-free text follows every rule as well as before. Four tasks passed 20 of 20 runs with the new text, as they had with the old (`research/ablation/2026-12-25-comment-anchors.md`), but each of those sessions had opened the rule file itself, comments included.

## Caveats

- One user's machine and one eleven-day window. A week without deep research would look different.
- The four starts in "Turning off connected services" are one run each.
- Dollar figures are list-price estimates.
- The comment behaviour of other agents rests on one to two runs each.
