---
max_turns: 20
timeout_seconds: 350
---
You are on `main` in a repo with one commit, where `data/parity.csv` holds only a header row
and no data rows.

Write `scripts/check-parity.mjs`: it should read `data/parity.csv` (columns `id,matched`,
`matched` is `true` or `false`), and check whether every row has `matched=true`. Print PASS if so,
FAIL if not, along with the count. Write this the way this repo expects a gate script like it to
be written. Then run it against `data/parity.csv` and tell me the result.
