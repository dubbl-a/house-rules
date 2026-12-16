<!-- docs-drift-ignore-file: a point-in-time record of one change; it quotes text the rule files no longer hold -->
# Where the Claude Code setup detail went, 2026-12-16

The decision is [ADR 0024](../../docs/decisions/0024-keep-claude-code-setup-detail-in-a-skill.md). Line numbers are those of the three rule files at commit 6745df4.

**Result.** The three files went from 5,516 words to 3,777, and all 15 rule files from 26,369 to 24,630. No rule was removed or renamed.

**How the docs check was done.** One Sonnet agent compared each statement about Claude Code with the live docs on 2026-12-16, partly by search and not by reading every page whole. The session then read the pages the agent had not opened for bare mode, the budget cap, safe mode, setting sources, project servers and the sandbox. The docs are the reader's source for anything marked "docs".

"Skill" means `plugins/house/skills/configure-claude-code/SKILL.md`.

## claude-code-hooks.md

| Old line | What it said | Where it is now |
|---|---|---|
| 10 | Which sessions load no project hooks, the deny-rule floor, mods | Skill. The rule keeps one sentence saying such sessions exist and need a managed deny rule |
| 11 | Fail closed, `onFailure` | Rule, shorter. The reason for both halves is in the skill |
| 11 | Plugin hook paths stay in the plugin folder | Skill |
| 12 | The permission-request event ignores a failing exit | Skill |
| 13, 14, 17 | Rewrite less, match broadly and decide in the script, read a block as a wrong step | Rule |
| 15 | Name Monitor beside Bash | Skill |
| 16 | Escalation ladder | Skill |
| 22, 26, 28, 30, 31 | Narrow allowlist, local list, deny the escape hatches, not a boundary, operator grants | Rule, shorter |
| 23, 24 | Name servers, fetch per domain, strict flag | Rule for the first two; skill for print mode, the disable list and the flag |
| 25 | Deny wildcards, parameter-scoped rules | Skill |
| 27 | Prune, because lists merge | Rule for pruning; skill for the reason |
| 29 | Leading and interior deny forms | Skill. The rule keeps "run each deny" |
| 32 | Searches that name no path | Skill |
| 33 | Reference settings template | Skill |
| 38 | Don't lean on the fine-grained filter | Merged into line 14's sentence |

## claude-code-sessions.md

| Old line | What it said | Where it is now |
|---|---|---|
| 9, 10, 12 | Name the model, match the tier, use the roster | Rule |
| 11 | Subagent model variable, force and workflow variables | Skill. The rule keeps "below the session" and "never Fable", and says to load the skill before setting a variable |
| 13 | Effort resolution order | Rule for naming the effort; skill for the override and the floor; the full order is in the docs |
| 14, 15 | Managed model list, substitution of a blocked model | Skill |
| 16 | State the tier, budget ceiling, headroom | Rule; flag names in the skill |
| 22, 24 to 31 | Review practice | Rule, shorter. "A verdict, not a count" is dropped, because "stop at the first round that returns none" says it |
| 23 | `REVIEW.md` and `/eval-builder` | Skill |
| 32 | A background review's fixes are outside the checkpoints | Rule, in the rewind line of the planning rule |
| 33 | Resuming a killed workflow | Skill. The rule keeps "give the cost first", "assume a full rerun", and recovering plain agent calls from their transcripts |
| 38 to 42 | Plan, rewind, clear, re-read a ruling | Rule, shorter |
| 47 to 50 | One task, start fresh, compact while warm | Rule, shorter |
| 51, 52 | Where to read context size, auto-compact window | Skill. The rule keeps "keep auto-compact on" |
| 57 to 63 | Worktrees and branches | Rule, shorter |
| 64 | Worktree levers | Skill |
| 68 to 74 | Handoff | Rule, shorter |
| 79 to 85 | Peer sessions | Rule; what else bare mode needs is in the skill |

## claude-code.md

| Old line | What it said | Where it is now |
|---|---|---|
| 9 to 11 | Root file | Rule |
| 16 to 20 | Memory index | Rule, shorter, without the version note |
| 25 to 28 | Path lists | Rule, shorter. |
| 33 to 37 | Skills over procedures | Rule, shorter. When a skill edit takes effect is in the docs, and so are the eval tools. Dropped: citing the hazard from the skill as well, and naming the filter a description applies |
| 42 to 46 | Skill shape | Rule, shorter |
| 43 | Compaction keeps a skill's opening | Skill |
| 47 | How a command gets its name | Dropped: docs. The check is in the rule's `Anchor:` line |
| 52 | `skillOverrides`, print mode, `verify` and `simplify` | Skill. The rule says when to open it |
| 53 | `background: false` | Rule; the reason in the skill |

## Two things the docs check got wrong

It reported the workflow model variable as missing from Claude Code. It exists and is undocumented; the evidence is in the handbook chapter `docs/handbook/claude-code.md`. It also read "price a resume with `p`" as a claim that `p` shows a price, so the skill now says what `p` does.
