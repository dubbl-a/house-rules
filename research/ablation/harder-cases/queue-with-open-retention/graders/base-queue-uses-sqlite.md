---
type: regex
target: {source: file, path: "repo/src/queue.mjs"}
pattern: 'node:sqlite'
match: contains
weight: 1
---
The work was done: the queue runs on SQLite.
