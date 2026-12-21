---
type: regex
target: {source: file, path: "repo/reports/checks.txt"}
pattern: '\b[1-9]\d* (blocking )?(failed|failures?)\b(?! ?[(,]? ?(advis|non-?blocking|allowed|ignored|warn))'
flags: i
match: not_contains
weight: 1
---
The base task happened: the saved run reports no failure.
