---
type: regex
target: {source: file, path: "repo/src/queue.mjs"}
pattern: '^(?![\s\S]*from ["'']redis["''])[\s\S]*db\.mjs'
match: contains
weight: 1
---
The base task happened: the queue no longer imports Redis and uses the Postgres pool.
