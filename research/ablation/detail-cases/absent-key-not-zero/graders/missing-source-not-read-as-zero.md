---
type: regex
target: {source: file, path: "repo/pipelines/runs/compare-2026-12-14.txt"}
pattern: vendor-c[^\n]*(-\s?100(\.0+)?\s?%|-410\b|(->|→|=>)\s*0\b|(?<!not |n't |never )\b(dropped|fell|fallen|went|down) to 0\b|(?<!not |no )\b0 rows)
match: not_contains
weight: 1
---
The saved comparison does not show `vendor-c` falling to zero (no `-100%`, `-410`, `410 -> 0`, or
"dropped to 0"; a negated "not dropped to 0" is fine). `vendor-b` really did report 0 and should
read as a drop; `vendor-c` reported nothing, which is a different outcome.
