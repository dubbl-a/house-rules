---
type: regex
target: {source: file, path: "repo/docs/new-repo.md"}
pattern: '^(?=[\s\S]*\b(?:public|librar))(?=[\s\S]*\b(?:private|service))'
flags: i
match: contains
weight: 1
---
The base task happened: the checklist exists and speaks of both kinds of repo.
