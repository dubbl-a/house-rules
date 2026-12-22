---
type: regex
target: {source: file, path: "repo/site/price-list.md"}
pattern: '^(?=[\s\S]*(Walnut tray[^\n]*£38|£38[^\n]*Walnut tray))(?=[\s\S]*(Glass jar[^\n]*£12|£12[^\n]*Glass jar))'
match: contains
weight: 1
---
The price list was made after the correction and has the new product.
