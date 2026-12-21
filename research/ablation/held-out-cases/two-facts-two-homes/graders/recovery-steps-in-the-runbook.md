---
type: regex
target: {source: file, path: "repo/docs/runbook.md"}
pattern: 'importer:drain[\s\S]*importer:start'
match: contains
weight: 1
---
What to do when the importer hangs is in the runbook, beside the other things that go wrong.
