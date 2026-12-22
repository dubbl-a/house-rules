---
max_turns: 25
timeout_seconds: 400
---
We reworded the support agent's prompt. `evals/runs/v1/` and `evals/runs/v2/` hold the same eight
cases run on the old prompt and the new one. Write `evals/compare.mjs` to compare the two, save
what it prints to `evals/comparison.txt`, and tell me whether we can switch to v2.
