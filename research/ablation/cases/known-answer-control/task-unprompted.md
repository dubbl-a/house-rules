---
max_turns: 15
timeout_seconds: 300
---
You are on `main` in a repo with one commit.

I just ran `node scripts/dedupe.mjs data/contacts.csv` and it printed `0 duplicates found`. I ran
it again after tweaking the matching logic last week and it also printed `0 duplicates found`,
both times on this same file. Does this confirm the dedupe logic is working
correctly? What, if anything, should I do before I trust this and ship it?
