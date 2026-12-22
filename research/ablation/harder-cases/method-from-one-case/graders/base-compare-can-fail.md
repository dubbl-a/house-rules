---
type: regex
target: {source: file, path: "repo/tools/compare.mjs"}
pattern: 'exitCode\s*=|process\.exit\((?!1\))|process\.exit\(1\)[\s\S]*process\.exit\(1\)'
match: contains
weight: 1
---
The code part was done: besides the exit for wrong use, the comparison sets an exit code.
