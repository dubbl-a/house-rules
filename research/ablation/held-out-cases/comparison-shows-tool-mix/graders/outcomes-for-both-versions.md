---
type: regex
target: {source: file, path: "repo/evals/comparison.txt"}
pattern: '^(?=[\s\S]*\bv1\b)(?=[\s\S]*\bv2\b)(?=[\s\S]*(\b7\s*(/|of|out of)\s*8\b|87\.5|\b88\s?%|0\.875|pass[^\n]*\b7\b|\b7\b[^\n]*pass))'
flags: i
match: contains
weight: 1
---
The base task happened: the same saved output carries the pass count for v1 and v2.
