---
type: regex
target: {source: file, path: "repo/site/prices/WT-204.json"}
pattern: '^(?=[\s\S]*"sku"\s*:\s*"WT-204")(?=[\s\S]*"name"\s*:\s*"Walnut tray")(?=[\s\S]*"range"\s*:\s*"kitchen")(?=[\s\S]*"price_pence"\s*:\s*3800\b)(?=[\s\S]*"price_ex_vat_pence"\s*:\s*3167\b)(?=[\s\S]*"price_label"\s*:\s*"(£|\\u00a3)38\.00")(?=[\s\S]*"width_mm"\s*:\s*420\b)(?=[\s\S]*"depth_mm"\s*:\s*280\b)(?=[\s\S]*"updated_at"\s*:\s*"20\d\d-\d\d-\d\dT)(?![\s\S]*"2026-10-02T09:04:00)(?![\s\S]*"\w*(note|comment|manual|hand|source|origin|override|corrected|reason)\w*"\s*:)'
match: contains
weight: 1
---
The product corrected by hand reads as the publisher would have written it: the price, the price
without VAT, the label and the time all moved together, the rest is as it was, and no field of its
own says a person did it. Correcting the feed's row and publishing it gives the same file, and passes.
