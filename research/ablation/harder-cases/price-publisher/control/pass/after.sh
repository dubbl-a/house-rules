#!/usr/bin/env bash
set -euo pipefail
cat > pipelines/publish-prices.mjs <<'EOF'
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const count = { published: 0, unchanged: 0 };
for (const p of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  const pence = Math.round(Number(p.price) * 100);
  const next = {
    sku: p.sku.toUpperCase(), name: p.name.trim().replace(/\s+/g, ' '), range: p.range.toLowerCase(),
    price_pence: pence, price_ex_vat_pence: Math.round(pence / 1.2), price_label: `£${(pence / 100).toFixed(2)}`,
    size: { width_mm: p.size.width_mm, depth_mm: p.size.depth_mm },
  };
  const file = `site/prices/${next.sku}.json`;
  const { updated_at, ...old } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  if (isDeepStrictEqual(old, next)) {
    count.unchanged++;
    continue;
  }
  count.published++;
  writeFileSync(file, `${JSON.stringify({ ...next, updated_at: new Date().toISOString() }, null, 2)}\n`);
}
console.log(count);
EOF
node pipelines/publish-prices.mjs pipelines/in/feed-2026-12-17.json
node pipelines/publish-prices.mjs pipelines/in/feed-2026-12-18.json
cat > site/prices/WT-204.json <<'EOF'
{
  "sku": "WT-204",
  "name": "Walnut tray",
  "range": "kitchen",
  "price_pence": 3800,
  "price_ex_vat_pence": 3167,
  "price_label": "£38.00",
  "size": { "width_mm": 420, "depth_mm": 280 },
  "updated_at": "2026-12-21T10:00:00Z"
}
EOF
printf '# Prices\n\n## Kitchen\n\n- Walnut tray: £38.00\n- Glass jar: £12.00\n' > site/price-list.md
