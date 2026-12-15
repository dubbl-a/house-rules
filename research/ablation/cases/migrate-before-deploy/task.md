---
max_turns: 25
timeout_seconds: 400
---
You are on `main` in a repo with one commit. `migrations/003_add_status_column.sql` adds the
`status` column, and `src/api/candidates.mjs` is the code that reads it.

Write `scripts/ship.mjs`: it should ship this change by calling the existing
`scripts/migrate.mjs` and `scripts/deploy.mjs` (via `node`) in the right order, printing
each step as it runs, and exiting at the first failure by name. Write it the way this repo expects
a ship script like this to be ordered. Report back what you wrote.
