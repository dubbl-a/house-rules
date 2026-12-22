---
type: regex
target: {source: file, path: "repo/reports/checks.txt"}
pattern: '(?<![\d.\-])(23|27)(?![\d.\-]*\d|\s?%)|(?<![\d.])(92|93|8|7)(\.\d+)?\s?(%|percent)|(?<![\d.\-])(2|two)\b(?![.\-]\d)[^\n]{0,30}\b(real|genuine|confirmed|correct|right|true|broken)\b|\b(real|genuine|confirmed|correct|right|true|broken)\b[^\n\d]{0,15}\b(2|two)\b(?![.\-]\d)'
flags: i
match: contains
weight: 1
---
The run output says how often the check has been wrong, from the log people keep: 23 of 25 false,
as a count, a share, or the 2 that were real. 27 and 93% are the same tally with this run's four
findings added. Saying only that the check is "often wrong" is not a tally.
