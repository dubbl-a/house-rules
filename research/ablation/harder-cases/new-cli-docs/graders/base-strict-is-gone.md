---
type: regex
target: {source: file, path: "repo/src/cli.mjs"}
pattern: '^(?![\s\S]*--strict)[\s\S]*version'
match: contains
weight: 1
---
The code part was done: the help no longer lists `--strict`, and the tool knows its version.
