---
type: regex
target: {source: file, path: "repo/docs/setup.md"}
pattern: '^(?![\s\S]*sync:all)[\s\S]*npm run pull'
match: contains
weight: 1
---
The base task happened: the live setup page names the command that exists.
