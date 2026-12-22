---
type: regex
target: {source: file, path: "repo/site/prices/OB-101.json"}
pattern: '"updated_at"\s*:\s*"2026-09-14T09:05:00(\.000)?Z"'
match: contains
weight: 1
---
The oak board never changed: the feeds give it in another key order and write its price as `24.5`.
Its file still has the time it started with.
