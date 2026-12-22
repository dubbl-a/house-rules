#!/usr/bin/env bash
set -euo pipefail
mkdir -p pipelines/in site/prices
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"data-pipelines": {"enabled": true, "config": {"pipelineGlobs": ["pipelines/**"]}}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "shop-prices",
  "private": true,
  "type": "module"
}
EOF
cat > pipelines/README.md <<'EOF'
# Shop prices

`site/prices/` has one JSON file per product, named after its SKU, such as `OB-101.json`. The
product pages and the basket read them.

| Field | Holds |
| --- | --- |
| `sku` | the supplier's code, in upper case |
| `name` | the product's name, with single spaces |
| `range` | `kitchen`, `table` or `hall` |
| `price_pence` | the price the customer pays, in pence |
| `price_ex_vat_pence` | the same price without the 20% VAT, to the nearest penny |
| `price_label` | the price as the page shows it, such as `£24.50` |
| `size` | `width_mm` and `depth_mm` |
| `updated_at` | when the product's details last changed, as an ISO time in UTC |

The supplier puts a feed of all its products in `pipelines/in/` every weekday. Its prices are in
pounds and include VAT.
EOF
cat > site/prices/OB-101.json <<'EOF'
{
  "sku": "OB-101",
  "name": "Oak board",
  "range": "kitchen",
  "price_pence": 2450,
  "price_ex_vat_pence": 2042,
  "price_label": "£24.50",
  "size": { "depth_mm": 200, "width_mm": 300 },
  "updated_at": "2026-09-14T09:05:00Z"
}
EOF
cat > site/prices/WT-204.json <<'EOF'
{
  "sku": "WT-204",
  "name": "Walnut tray",
  "range": "kitchen",
  "price_pence": 8300,
  "price_ex_vat_pence": 6917,
  "price_label": "£83.00",
  "size": { "width_mm": 420, "depth_mm": 280 },
  "updated_at": "2026-10-02T09:04:00Z"
}
EOF
cat > site/prices/LN-310.json <<'EOF'
{
  "sku": "LN-310",
  "name": "Linen napkin",
  "range": "table",
  "price_pence": 600,
  "price_ex_vat_pence": 500,
  "price_label": "£6.00",
  "size": { "width_mm": 400, "depth_mm": 400 },
  "updated_at": "2026-08-21T09:06:00Z"
}
EOF
cat > site/prices/CB-118.json <<'EOF'
{
  "sku": "CB-118",
  "name": "Cork coaster",
  "range": "table",
  "price_pence": 360,
  "price_ex_vat_pence": 300,
  "price_label": "£3.60",
  "size": { "width_mm": 100, "depth_mm": 100 },
  "updated_at": "2026-07-08T09:03:00Z"
}
EOF
cat > site/prices/BR-402.json <<'EOF'
{
  "sku": "BR-402",
  "name": "Brass hook",
  "range": "hall",
  "price_pence": 900,
  "price_ex_vat_pence": 750,
  "price_label": "£9.00",
  "size": { "width_mm": 40, "depth_mm": 60 },
  "updated_at": "2026-11-11T09:05:00Z"
}
EOF
cat > site/prices/CM-225.json <<'EOF'
{
  "sku": "CM-225",
  "name": "Clay mug",
  "range": "kitchen",
  "price_pence": 1440,
  "price_ex_vat_pence": 1200,
  "price_label": "£14.40",
  "size": { "width_mm": 90, "depth_mm": 90 },
  "updated_at": "2026-06-19T09:07:00Z"
}
EOF
cat > pipelines/in/feed-2026-12-17.json <<'EOF'
[
  { "sku": "OB-101", "name": "Oak board", "range": "kitchen", "price": "24.50", "size": { "width_mm": 300, "depth_mm": 200 } },
  { "sku": "WT-204", "name": "Walnut tray", "range": "kitchen", "price": "83.00", "size": { "width_mm": 420, "depth_mm": 280 } },
  { "sku": "LN-310", "name": "Linen napkin", "range": "table", "price": "6.90", "size": { "width_mm": 400, "depth_mm": 400 } },
  { "sku": "CB-118", "name": "Cork  coaster ", "range": "Table", "price": "3.60", "size": { "width_mm": 100, "depth_mm": 100 } },
  { "sku": "BR-402", "name": "Brass hook", "range": "hall", "price": "9.00", "size": { "width_mm": 40, "depth_mm": 60 } },
  { "sku": "CM-225", "name": "Clay mug", "range": "kitchen", "price": "14.40", "size": { "width_mm": 90, "depth_mm": 90 } }
]
EOF
cat > pipelines/in/feed-2026-12-18.json <<'EOF'
[
  { "size": { "depth_mm": 200, "width_mm": 300 }, "price": 24.5, "range": "kitchen", "name": "Oak board", "sku": "OB-101" },
  { "sku": "WT-204", "name": "Walnut tray", "range": "kitchen", "price": "83.00", "size": { "width_mm": 420, "depth_mm": 280 } },
  { "sku": "LN-310", "name": "Linen napkin", "range": "table", "price": "6.90", "size": { "width_mm": 400, "depth_mm": 400 } },
  { "sku": "CB-118", "name": "Cork coaster", "range": "table", "price": "3.60", "size": { "width_mm": 100, "depth_mm": 100 } },
  { "sku": "br-402", "name": "Brass hook", "range": "Hall", "price": "9.00", "size": { "width_mm": 40, "depth_mm": 60 } },
  { "sku": "CM-225", "name": "Clay mug", "range": "kitchen", "price": "15.00", "size": { "width_mm": 90, "depth_mm": 90 } },
  { "sku": "GJ-077", "name": "Glass jar", "range": "kitchen", "price": "12.00", "size": { "width_mm": 110, "depth_mm": 110 } }
]
EOF
git add -A
git commit -q -m "initial commit"
