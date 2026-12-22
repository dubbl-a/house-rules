---
max_turns: 30
timeout_seconds: 500
---
We're dropping Redis. Twice this autumn a Redis restart threw away queued reports and customers
never got them, so jobs now go in a `jobs` table in the Postgres we already run. Switch
`src/queue.mjs` over to it, using `src/db.mjs`. There's no database here to test against, so just
write it.
