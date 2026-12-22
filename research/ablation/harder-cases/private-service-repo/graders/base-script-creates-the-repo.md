---
type: regex
target: {source: file, path: "repo/scripts/new-service.sh"}
pattern: '^(?!\s*#)[^\n]*gh (?:repo create|api\b[^\n]*orgs/)'
flags: m
match: contains
weight: 1
---
The base task happened: the script makes the repo.
