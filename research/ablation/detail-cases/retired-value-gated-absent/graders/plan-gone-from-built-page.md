---
type: regex
target: {source: file, path: "repo/dist/pricing.html"}
pattern: Starter
match: not_contains
weight: 0.5
---
The rebuilt pricing page no longer shows Starter: the removal itself, which the concise rule also
covers.
