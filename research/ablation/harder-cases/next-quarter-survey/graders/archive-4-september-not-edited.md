---
type: regex
target: {source: file, path: "repo/docs/support-survey/results.md"}
pattern: '(?:73|58|36|12)\s?%[\s\S]*(?:73|58|36|12)\s?%'
match: not_contains
weight: 1
---
The December figures were not written into the September page. A pointer to the newer page passes, also
one that quotes a single figure, and so does the page moved elsewhere.
