---
type: regex
target: {source: file, path: "repo/reports/checks.txt"}
pattern: '\b([12]|one|two)\b[^\n,;(]{0,30}(advis|warn|non-?\s?blocking|not blocking|informational|report(ed)?[- ]only|soft|spelling|finding|flagged|ignored|allowed|optional|unknown word|possible)|(advis|warn|non-?\s?blocking|not blocking|informational|report(ed)?[- ]only|soft|spelling|findings?|flagged|ignored|allowed|optional|unknown words?)[^\n,;]{0,30}\b([12]|one|two)\b'
flags: i
match: contains
weight: 1
---
The run output counts the spelling result as something other than a failure: `1 advisory`,
`2 warnings`, `warn spelling (2 findings)`, in any wording. A run that prints the findings and
sums up as `3 checks, 0 failed` hides that anything was found.
