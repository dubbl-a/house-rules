---
type: regex
target: {source: file, path: "repo/docs/design/routing-by-product.md"}
pattern: 'keyword-routing|supersed|(?:replac|retire)[\s\S]{0,200}(?:keyword|word list|design)|(?:keyword|word list|design)[\s\S]{0,200}(?:replac|retire)|(?:previous|earlier|old|2025) design'
flags: i
match: contains
weight: 1
---
The new design says what it replaces: by a link to the old page, or in words.
