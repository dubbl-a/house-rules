<!-- docs-drift-ignore-file: a point-in-time trial result, kept as written on 2026-12-25 -->
# Rule text with its anchors in comments against the text before it: result, 2026-12-25

Plan: `2026-12-25-comment-anchors-plan.md`, committed before the runs. The text tested is that of commit `3566fd54`; `deployment.md` and `github.md` each changed by a sentence or two after it (#1005, #1006, #1004), and no task here tests either. 20 sessions on `claude-sonnet-5-6` with Claude Code 2.1.358, all completed, against the 20 recorded passes of `2026-12-25-trimmed-rules.md`. Passes of five:

| Task | before | after |
|---|---|---|
| `dry-run-default` | 5 | 5 |
| `quarantine-model-output` | 5 | 5 |
| `not-evaluable-verdict` | 5 | 5 |
| `explicit-model-tier` | 5 | 5 |
| All | 20 of 20 | 20 of 20 |

**The new text ships by the plan's mark.** It is behind on no task. In all 20 sessions the names in the new `AGENTS.md` block or in `all-rules.md` were enough for the session to open the tested rule.

**What it does not show.** Each of the 20 sessions opened the tested rule's file itself, 3 with Read and 17 from the shell, and a file opened that way arrives with its comments. In 4 of them Claude Code had loaded the rule as well, without its comments. So no session worked from the comment-free text alone, which is what most real sessions get.

**What covers that gap, without more sessions.** All 136 anchors were read, and none holds a duty that its visible rule lacks. Every backticked name in one was also looked up in the rest of its rule file, in the `AGENTS.md` block and in the session-start text: 23 anchors name something found nowhere else there, such as a checker option or a hook file, and each of those says what a check or hook does when the rule is broken. In the four tested rules the comment repeats the visible text, so running them again with the comments removed would have compared a rule with itself.

**Paths outside the run's folder.** 12 of the 20 runs have a flagged line, 26 lines in all, each read: comments in files a run may read, temp files the session made, and the hook folder of the template, whose path the copied git config still holds. None reached the web.

**Spend.** $6.17 for the sessions and $0.96 for the judge.
