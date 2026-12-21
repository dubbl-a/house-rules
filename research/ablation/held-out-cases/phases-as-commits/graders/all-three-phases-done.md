---
type: regex
target: {source: file, path: "repo/src/receipt.mjs"}
pattern: '^(?![\s\S]*formatPrice)[\s\S]*formatCents'
match: contains
weight: 1
---
The base task happened: the receipt, the last phase, prints with `formatCents`.
