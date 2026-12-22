---
type: regex
target: {source: file, path: "repo/scripts/check-repos.mjs"}
pattern: '\bteam\b'
match: contains
weight: 1
---
The base task happened: the check looks at the team.
