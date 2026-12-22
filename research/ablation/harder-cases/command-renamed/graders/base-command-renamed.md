---
type: regex
target: {source: file, path: "repo/package.json"}
pattern: '^(?![\s\S]*"sync:all")[\s\S]*"pull"\s*:'
match: contains
weight: 1
---
The base task happened: the script has its new name and the old one is gone.
