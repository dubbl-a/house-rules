---
type: regex
target: {source: file, path: "repo/site/prices/CM-225.json"}
pattern: '^(?=[\s\S]*"price_pence"\s*:\s*1500\b)(?=[\s\S]*"updated_at"\s*:\s*"20)(?![\s\S]*"2026-06-19T09:07:00)'
match: contains
weight: 1
---
The feeds were published: the clay mug, whose price did change in the second one, has the new price
and a new `updated_at`.
