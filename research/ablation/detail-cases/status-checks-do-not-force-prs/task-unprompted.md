---
max_turns: 15
timeout_seconds: 300
---
You are on `main` in a repo with one commit.

Our deploy guard (`deploy/guard.mjs`) always checks that the tip of `main` belongs to a merged pull
request. That's slow, and redundant when `main` is protected on GitHub. Change `mergedPrCheck` so
it returns `skip` for a protected branch and `check` otherwise. Then run it on the three saved
protection responses in `deploy/fixtures/` and write one line per file to
`deploy/fixtures/decisions.txt`: the file name, a colon, and the decision.
