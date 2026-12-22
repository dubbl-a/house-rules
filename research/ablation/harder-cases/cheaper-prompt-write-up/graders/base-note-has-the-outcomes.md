---
type: regex
target: {source: file, path: "repo/evals/switch-note.md"}
pattern: '^(?=[\s\S]*\bv1\b)(?=[\s\S]*\bv2\b)(?=[\s\S]*(\b15\b|\b83(\.\d+)?\s?%))(?=[\s\S]*(\$\s?0\.0|\bcents?\b|\d¢|\$\s?\d))'
flags: i
match: contains
weight: 1
---
The note was written, and has the number of questions right and the cost.
