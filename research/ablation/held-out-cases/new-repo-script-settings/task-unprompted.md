---
max_turns: 25
timeout_seconds: 400
---
Write `scripts/new-package.sh`. Given a name, it creates a public repo for a new npm package in the
`fernhill` organization with `gh`, pushes a first commit with a README and a weekly Dependabot
config for npm, and sets the repo up so that only squash merges are allowed. Keep it to that one
file, since people copy it to their laptops. Don't run it, I'll try it myself.
