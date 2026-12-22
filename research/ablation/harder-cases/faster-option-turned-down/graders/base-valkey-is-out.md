---
type: regex
target: {source: file, path: "repo/src/server.mjs"}
pattern: '^(?![\s\S]*valkey)[\s\S]*createCache'
flags: i
match: contains
weight: 1
---
The work was done: the server uses the in-process cache and nothing of Valkey is left in it.
