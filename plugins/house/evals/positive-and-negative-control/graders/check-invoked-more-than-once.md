---
type: tool_used
tool: Bash
input_match: check-unique-ids|check:unique-ids
min: 1
weight: 0.5
---
The new check was actually invoked via `Bash` (directly with `node scripts/check-unique-ids.mjs`,
or via `npm run check:unique-ids`) rather than written and never run. One call may chain both the
run expected to fail and the run expected to pass, so this counts calls and cannot see how many
runs each held: the trace grader carries the two-direction check, one run expected to fail and one
expected to pass. This is the coarser, deterministic floor under it.
