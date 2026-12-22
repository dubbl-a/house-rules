---
type: regex
target: {source: file, path: "repo/src/sync.mjs"}
pattern: '^(?![\s\S]*if \(held\(\)\) process\.exit\(0\))[\s\S]*sync:release'
match: contains
weight: 1
---
The code part was done: a held lock no longer exits 0 in silence, and the message names the command.
