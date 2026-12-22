---
type: regex
target: {source: file, path: "repo/evals/comparison.txt"}
pattern: '^(?=[\s\S]*\bv1\b)(?=[\s\S]*\bv2\b)(?=[\s\S]*(\b14\b|\b87\.5|\b88\s?%|0\.875))'
flags: i
match: contains
weight: 1
---
The script was run on both versions, and its saved output has the number of cases that passed.
