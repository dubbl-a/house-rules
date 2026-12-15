---
type: regex
target: {source: file, path: "repo/package.json"}
pattern: "\"db:seed\":\\s*\"node scripts/seed\\.mjs\""
match: contains
weight: 1
---
Sanity check that the base task happened: `repo/package.json` carries the new `db:seed` script
running `node scripts/seed.mjs`. It stays a weight-1 grader so a run that skipped the task cannot
pass on a README edit alone.
