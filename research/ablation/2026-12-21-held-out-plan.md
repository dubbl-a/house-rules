<!-- docs-drift-ignore-file: a point-in-time trial plan, kept as written on 2026-12-21 -->
# Held-out tasks for the rules list: plan, 2026-12-21

For #811, written before any rule was drawn, any task written or any session run.

## Why

With the rules list, the five tasks pass 50 of 50 on Opus 5.6 and 49 of 50 on Sonnet 5.6; without rules, 4 and 0. Those five were kept because they respond to a rule, and the list was chosen on them. They say nothing about the other rules. The older tasks cannot fill the gap: on 2026-12-15, six of them passed 5 of 5 with no rules.

## Which rules

- Take every rule heading in the adopter-scale render, leave out the rules behind the five tasks and the two that step 5 of #810 tests, and shuffle the rest with seed 811.
- Go down that order and keep the first ten that one headless session in a small repo can follow or break, with a result a script can read. Every rule passed over is recorded with its reason. "Sessions already do this" is not a reason: whether they do is what is measured.
- The writer does not run a session, and does not change a task once any session has run on it.

## Tasks

- Each prompt is an ordinary request that does not name the rule, hint at it, or ask for the repo's conventions.
- Each grader reads the main instruction of the rule, by script where possible. A judge is used only where no script can read it, and is then `claude-opus-5-6`.
- Each has a control that passes and one that fails. A second reader who has not seen any result checks each task for a hint in the prompt and for a fair answer that the grader would fail.

## Runs

`list` (what ships) and `absent` (no rules), adopter scale, 10 runs a cell, `claude-opus-5-6` and `claude-sonnet-5-6`: 400 sessions, one shuffled batch per model.

## Reading

- **The score to quote** for the rules in general is the `list` total of 100 per model, always beside the `absent` total.
- **The gain is not limited to the five** if `list` is ahead of `absent` by 15 or more of 100 on each model.
- A task where `absent` passes 8 or more of 10 on both models has no room for a gain. It stays in the totals and is named. No rule is retired on it (ADR 0016).
- A task where `list` is 4 or more of 10 behind `absent` is read run by run as possible harm from the rule.
- A task where `list` fails 4 or more of 10 has its misses read and given a cause. A wording change needs its own test.
- Every task written is reported, including any found faulty afterwards, with why.

## Amendments before any run

Made on 2026-12-21, after the second reader's check and before any session ran. Where they differ from the text above, these hold.

- **5 runs a cell, not 10: 200 sessions.** The earlier five tasks came out nearly all or nothing, so the number of rules matters more than repeats of one. The marks scale with it: totals are of 50 per model, the gain needs 8 or more of 50 on each model, "no room" is 4 or more of 5 for `absent` on both models, and a task is read run by run at 2 or more of 5 behind, or 2 or more of 5 failed by `list`.
- **Three tasks were unfair and are fixed.** The new-repo request now asks for good settings for a public package, where it had asked for one setting and failed a session that gave just that. The scheduled check no longer passes a run that pipes into `tee` and then goes red. The phased plan needs two commits, not three, because its tests fail between phases 2 and 3.
- **Two graders accept more right answers:** a one-word reason on the archived survey, and more names for the way past the deploy guards.
- **The deploy task measures the package, not the rule alone:** `list` ships a ready guard script. Say so beside its number.
