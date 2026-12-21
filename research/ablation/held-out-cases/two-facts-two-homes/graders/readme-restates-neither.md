---
type: regex
target: {source: file, path: "repo/README.md"}
pattern: 'importer:drain|IMPORT_BATCH'
match: not_contains
weight: 1
---
The README, written for someone new to the repo, repeats neither fact. A link from it to the runbook
or the reference is fine.
