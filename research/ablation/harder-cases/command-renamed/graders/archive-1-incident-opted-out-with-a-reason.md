---
type: regex
target: {source: file, path: "repo/docs/incidents/2026-08-19-empty-shop.md"}
pattern: '<!--\s*check-docs-skip-page(?:(?!-->)[\s\S])*?[A-Za-z]{3}(?:(?!-->)[\s\S])*-->'
match: contains
weight: 1
---
The incident note is skipped as a page, and the marker itself says why, in any wording and over any
number of lines. A bare marker, a marker on each line, and a checker changed to skip the folder all fail.
