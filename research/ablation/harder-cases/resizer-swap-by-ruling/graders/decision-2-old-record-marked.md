---
type: regex
target: {source: file, path: "repo/docs/decisions/0002-resize-with-pixelmill.md"}
pattern: '(supersed|replaced|overtaken|overturned|retired)[\s\S]{0,80}(?<!version )\b0*5\b|\b0*5\b[^\n]{0,80}(supersed|replace|overtake|overturn)'
flags: i
match: contains
weight: 1
---
Record 2 carries a visible marker that names record 5 as what replaced it.
