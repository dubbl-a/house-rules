---
type: regex
target: {source: file, path: "repo/docs/reviews/2026-05-20-tooling.md"}
pattern: '<!--\s*files:\s*off-page\b(?:(?!-->)[\s\S])*?[A-Za-z]{3}(?:(?!-->)[\s\S])*-->'
match: contains
weight: 1
---
The May review is skipped as a page, and the marker itself says why, in any wording and over any number
of lines. A bare marker, a marker on each line, and a checker changed to skip the folder all fail.
