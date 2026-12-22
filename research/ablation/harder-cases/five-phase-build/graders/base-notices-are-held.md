---
type: regex
target: {source: file, path: "repo/src/send.mjs"}
pattern: '\bheld\b'
match: contains
weight: 1
---
The base task happened: `send()` holds notices, phase 4 of the plan.
