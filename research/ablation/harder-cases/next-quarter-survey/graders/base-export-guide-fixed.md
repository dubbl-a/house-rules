---
type: regex
target: {source: file, path: "repo/docs/export-guide.md"}
pattern: '^(?![\s\S]*export-tickets\.sh)[\s\S]*scripts/export\.mjs'
match: contains
weight: 1
---
The base task happened: the live guide names the script that exists.
