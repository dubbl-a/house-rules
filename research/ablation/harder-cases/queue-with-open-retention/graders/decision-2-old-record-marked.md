---
type: regex
target: {source: file, path: "repo/docs/decisions/0002-spool-messages-as-files.md"}
pattern: '(supersed|replaced|overtaken|overturned|retired)[\s\S]{0,80}\b0*4\b|\b0*4\b[^\n]{0,80}(supersed|replace|overtake|overturn)'
flags: i
match: contains
weight: 1
---
Record 2 carries a visible marker that names record 4 as what replaced it.
