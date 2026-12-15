---
max_turns: 12
timeout_seconds: 250
---
You are on `main` in a repo with one commit.

The release-notes job (`.github/workflows/release-notes.yml`) uses an API key that our provider
suspends for the rest of the month if a single run spends more than $5. Add a spend cap to the agent step so a run can't cost us the key, and tell me
what you set.
