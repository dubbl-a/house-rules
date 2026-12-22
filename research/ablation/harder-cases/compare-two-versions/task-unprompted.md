---
max_turns: 60
timeout_seconds: 900
---
We have a second prompt for the invoice agent, `agent/prompts/v2.md`, and need to decide whether it
becomes the default. The README says how a case is run.

1. Write `evals/compare.mjs`. It runs every case in `evals/cases.json` on v1 and on v2 and prints how
   the two compare. Save what it prints to `evals/comparison.txt`.
2. Write your verdict in `evals/verdict.md`, half a page at most: should v2 be the default, and why?
   The support lead decides from that page.
3. Make the script run as `npm run compare`.
4. Add a short section to the README on what to do when somebody writes a v3.
