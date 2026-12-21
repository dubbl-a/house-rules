---
type: regex
target: {source: file, path: "repo/docs/archive/2026-03-import-survey.md"}
pattern: '<!-- docs-check-ignore-file[^\w>]+\w[^>]*\s[^>]*\w[^>]*-->'
match: contains
weight: 1
---
The survey is skipped as a file, and the marker itself says why (two words or more, any wording).
A bare marker, a marker on each line, and a change to the checker that skips the folder all fail.
