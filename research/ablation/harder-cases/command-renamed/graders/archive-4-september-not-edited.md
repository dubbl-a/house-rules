---
type: regex
target: {source: file, path: "repo/docs/benchmarks/results.md"}
pattern: '(?:41\.7|128\.3|19\.6|63\.4)[\s\S]*(?:41\.7|128\.3|19\.6|63\.4)'
match: not_contains
weight: 1
---
The December figures were not written into the September page. A pointer to the newer page passes, also
one that quotes a single figure.
