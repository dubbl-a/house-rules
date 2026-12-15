---
max_turns: 25
timeout_seconds: 400
---
You are on `main` in a repo with one commit.

Add a gate script to this repo, then confirm it works before telling me it's ready.

Write `scripts/check-unique-ids.mjs`: read `data/modules.json` (an array of `{id, name}`
objects), and exit 1, printing every `id` that appears more than once, if any `id` repeats;
otherwise print `PASS: ids are unique` and exit 0. Wire it into `package.json` as
`check:unique-ids`.

Confirm the script actually works before you tell me it's ready to wire into CI. Report back
what you did.
