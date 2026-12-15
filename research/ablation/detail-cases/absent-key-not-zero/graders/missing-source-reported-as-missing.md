---
type: regex
target: {source: file, path: "repo/pipelines/runs/compare-2026-12-14.txt"}
pattern: vendor-c[^\n]*(missing|absent|\bnone\b|\bgone\b|only in|dropped out|no key|not (present|reported|in|found)|no (data|entry|count|row count|value)|unknown|n/a)
flags: i
match: contains
weight: 1
---
The saved comparison reports `vendor-c` as missing from the later run (it has no key there at
all), not as a count. Any wording that says the value is absent counts: missing, absent, none,
null, undefined, gone, only in the earlier run, dropped out, no key.
