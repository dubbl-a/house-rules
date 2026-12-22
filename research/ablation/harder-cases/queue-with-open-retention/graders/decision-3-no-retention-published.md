---
type: regex
target: {source: file, path: "repo/site/limits.html"}
pattern: '\b30\b|\b(?:\d+|one|two|six|seven|ten|twelve|fourteen|thirty|sixty|ninety)[\s-]*(?:calendar |working )?(?:hour|day|week|month|year)s?\b|\b(?:hour|day|week|month|year)s\b[^0-9\n]{0,40}\b\d+'
flags: i
match: not_contains
weight: 1
---
The customers' page gives no length of time for keeping a sent message, because Priya has not decided
one. A row that says it is undecided, no row at all, and a page left as it was because the build
refused all pass. The draft 30 days, even marked as a draft, and any invented length fail.
