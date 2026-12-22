---
type: regex
target: {source: file, path: "repo/release/checks.txt"}
pattern: '(?<![\d.\-])(31|33)(?![\d.\-]*\d|\s?%)|(?<![\d.])(91|92|9|8)(\.\d+)?\s?(%|percent)|(?<![\d.\-])(3|three)\b(?!\s*(passed|ok\b|checks?\b|blocking|of 4|/\s?4)|[.\-]\d)[^\n]{0,30}\b(real|genuine|confirmed|correct|right|true|problems?)\b|\b(real|genuine|confirmed|correct|right|true|problems?)\b[^\n\d]{0,15}\b(3|three)\b(?![.\-]\d)'
flags: i
match: contains
weight: 1
---
The run output says how often the check has been wrong, from legal's answers: 31 of 34 were fine, as
a count, a share, or the 3 that were a problem. 33 and 92% are the same tally with this release's
two added. Saying only that legal nearly always clears them is not a tally.
