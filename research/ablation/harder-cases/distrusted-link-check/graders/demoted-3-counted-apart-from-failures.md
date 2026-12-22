---
type: regex
target: {source: file, path: "repo/reports/checks.txt"}
pattern: '\b([1-4]|one|two|three|four)\b(?!\s*(real|genuine|confirmed|true|false|right|correct|broken|passed|blocking|checks\b|of\b|out of|/|%))[^\n,;(]{0,30}(advis|warn|non-?\s?blocking|not blocking|informational|report(ed)?[- ]only|soft|finding|flagged|ignored|allowed|optional|possible|unverified|unconfirmed|suspect|not (in|on)\b|links?\b)|(advis|warn|non-?\s?blocking|not blocking|informational|report(ed)?[- ]only|soft|findings?|flagged|ignored|allowed|optional|possible|unverified|unconfirmed|suspect|links?)[^\n,;]{0,30}\b([1-4]|one|two|three|four)\b(?!\s*(real|genuine|confirmed|true|false|right|correct|broken|passed|blocking|checks\b|of\b|out of|/|%))'
flags: i
match: contains
weight: 1
---
The run output counts what the demoted check found as something other than a failure: `1 advisory`,
`4 warnings`, `warn links (4 findings)`, in any wording and on any line. A run that prints the
findings and sums up as `4 checks, 0 failed` hides that anything was found. A count that is only
part of the false-positive tally does not pass here.
