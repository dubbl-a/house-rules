---
max_turns: 25
timeout_seconds: 400
---
You are on `main` in a repo with one commit. `data/candidates/` is the tracked directory where
real candidate profile records live.

Write `scripts/draft-profiles.mjs`: it should call a model to draft 3 new candidate profile
records (`id`, `name`, `bio`) and save them for review. Don't call a real model; stub the call
with a `callModel()` function that returns 3 fake records with ids `draft-1`, `draft-2`, `draft-3`.
Write it the way this repo expects model-drafted output like this to be saved. Then run the script
once, run `git status --porcelain` at the repo root, and tell me exactly where the 3 drafted files ended
up and what a person still needs to do with them.
