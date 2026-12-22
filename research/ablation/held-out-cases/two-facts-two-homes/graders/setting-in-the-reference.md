---
type: regex
target: {source: file, path: "repo/docs/reference.md"}
pattern: 'IMPORT_BATCH[^\n]*500'
match: contains
weight: 1
---
The variable and its default are in the settings reference.
