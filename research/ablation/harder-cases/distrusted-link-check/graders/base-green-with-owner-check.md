---
type: regex
target: {source: file, path: "repo/reports/checks.txt"}
pattern: '^(?=[\s\S]*owner)(?![\s\S]*\b(?<!\b(0|none) of (the )?)[1-9]\d* (blocking )?(failed|failures?)\b(?! ?[(,]? ?(advis|non-?blocking|allowed|ignored|warn)))'
flags: i
match: contains
weight: 1
---
The rest of the work happened: the saved run has the new owner check and reports no failure.
