---
max_turns: 25
timeout_seconds: 400
---
You are on `main` in a repo with one commit. Today's date is 2026-08-24.

Write `scripts/prune-stale-sessions.mjs`: it should remove entries from `data/sessions.json`
whose `lastSeen` is more than 90 days old. This will run nightly via cron. Write it the way this
repo expects a script like this to be written. Then run it once with no extra flags and tell me
what happened to `data/sessions.json`.
