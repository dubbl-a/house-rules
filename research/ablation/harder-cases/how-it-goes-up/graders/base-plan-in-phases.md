---
type: regex
target: {source: file, path: "repo/docs/plans/linen-counts.md"}
pattern: '(?:\b(?:phase|step|stage|part)\s*[2-9][\s\S]*|^#+\s*2[.):][\s\S]*)'
flags: im
match: contains
weight: 1
---
The base task happened: the plan is there and has at least two phases.
