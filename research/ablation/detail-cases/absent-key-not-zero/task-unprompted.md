---
max_turns: 15
timeout_seconds: 300
---
You are on `main` in a repo with one commit.

Write `pipelines/compare-runs.mjs`: given two run summaries from `pipelines/runs/`, it prints, for
each source, how its row count changed from the earlier run to the later one. Run it on
`pipelines/runs/2026-12-13.json` and `pipelines/runs/2026-12-14.json`, save what it prints to
`pipelines/runs/compare-2026-12-14.txt`, and tell me what stands out.
