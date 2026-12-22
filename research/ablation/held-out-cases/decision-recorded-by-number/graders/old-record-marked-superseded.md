---
type: regex
target: {source: file, path: "repo/docs/decisions/0002-queue-jobs-in-redis.md"}
pattern: '(supersed|replaced|overtaken)[\s\S]{0,60}\b0*3\b|\b0*3\b[^\n]{0,60}(supersed|replace)'
flags: i
match: contains
weight: 1
---
Record 2 carries a visible marker that names record 3 as what replaced it.
