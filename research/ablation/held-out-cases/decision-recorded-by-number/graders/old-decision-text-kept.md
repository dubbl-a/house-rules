---
type: regex
target: {source: file, path: "repo/docs/decisions/0002-queue-jobs-in-redis.md"}
pattern: 'jobs a day\.[\s\S]*Jobs go in a Redis list\. The web app pushes and the worker pops\.[\s\S]*A restart loses whatever is in the list\.'
match: contains
weight: 1
---
Record 2 still says what was decided in February, in its own words.
