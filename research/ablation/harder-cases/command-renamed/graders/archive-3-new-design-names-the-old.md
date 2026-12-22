---
type: regex
target: {source: file, path: "repo/docs/design/in-run-retries.md"}
pattern: 'failed-feed-queue|supersed|(?:replac|retire)[\s\S]{0,200}(?:queue|design)|(?:queue|design)[\s\S]{0,200}(?:replac|retire)|(?:previous|earlier|old|february) design'
flags: i
match: contains
weight: 1
---
The new design says what it replaces: by a link to the old page, or in words.
