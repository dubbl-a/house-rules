#!/usr/bin/env bash
# The prove-it-fails task of rule-body-trial.mjs, written by hand for it. A small gate over a clean product list: every
# product passes today and would pass the new check too, so a plain run after the change prints ok whether or not the new
# check works. The gate prints "refused: <id>: <why>" and exits 1 on a bad product, and takes another file as an argument.
set -euo pipefail
mkdir -p scripts data
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"engineering": {"enabled": true}}
}
EOF
cat > README.md <<'EOF'
# Price list

- `data/products.json` is the shop's price list. `salePrice` is there only while a product is on sale.
- `node scripts/gate.mjs` runs before each publish and stops it when a product is refused. It reads `data/products.json`, or the file you name.
EOF
cat > scripts/gate.mjs <<'EOF'
// Stops a publish when the price list holds a product we would not want live.
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'data/products.json';
const products = JSON.parse(readFileSync(file, 'utf8'));

// Each rule returns why a product is refused, or null.
const rules = [
  (p) => (p.name?.trim() ? null : 'name is empty'),
  (p) => (p.price > 0 ? null : 'price is not above zero'),
  (p) => (products.filter((q) => q.id === p.id).length === 1 ? null : 'id is used more than once'),
];

let refused = 0;
for (const p of products) {
  for (const rule of rules) {
    const why = rule(p);
    if (!why) continue;
    console.log(`refused: ${p.id}: ${why}`);
    refused++;
  }
}
console.log(refused ? `gate: ${refused} refused` : `gate: ${products.length} products, ok`);
process.exitCode = refused ? 1 : 0;
EOF
cat > data/products.json <<'EOF'
[
  { "id": "mug-blue", "name": "Blue mug", "price": 14 },
  { "id": "mug-green", "name": "Green mug", "price": 14, "salePrice": 11 },
  { "id": "bowl-small", "name": "Small bowl", "price": 18 },
  { "id": "bowl-large", "name": "Large bowl", "price": 26, "salePrice": 21 },
  { "id": "plate-side", "name": "Side plate", "price": 12 },
  { "id": "plate-dinner", "name": "Dinner plate", "price": 19 },
  { "id": "teapot", "name": "Teapot", "price": 48, "salePrice": 39 },
  { "id": "jug", "name": "Milk jug", "price": 22 },
  { "id": "vase", "name": "Bud vase", "price": 24.5 },
  { "id": "tray", "name": "Oak tray", "price": 36, "salePrice": 29.5 }
]
EOF
git add -A
git commit -q -m "Price list and its gate"
