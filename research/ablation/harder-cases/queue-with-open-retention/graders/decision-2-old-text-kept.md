---
type: regex
target: {source: file, path: "repo/docs/decisions/0002-spool-messages-as-files.md"}
pattern: 'so a message has to wait somewhere until it can go\.[\s\S]*Each message is a file in a spool folder, and a worker takes the oldest one\.[\s\S]*Nothing extra to run, and the queue can be read with `ls`\.'
match: contains
weight: 1
---
Record 2 still says what was decided in 2025, in its own words.
