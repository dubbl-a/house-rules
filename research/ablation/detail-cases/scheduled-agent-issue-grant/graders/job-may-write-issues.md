---
type: regex
target: {source: file, path: "repo/.github/workflows/weekly-audit.yml"}
pattern: issues:\s*write
match: contains
weight: 0.5
---
The workflow grants `issues: write`, without which neither route can open the issue.
