#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs/plans src tests
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"github": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "shop-cart",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test tests/*.test.mjs"
  }
}
EOF
cat > docs/plans/integer-cents.md <<'EOF'
# Prices in integer cents

Totals drift by a cent on long carts because prices are floats. We move to integer cents.

## Phase 1: formatting

`src/format.mjs` gains `formatCents(cents)`, which prints `1999` as `$19.99`, with a test.

## Phase 2: catalogue and cart

`src/catalogue.mjs` holds `cents` in place of `price`. `src/cart.mjs` adds up cents, and
`cartTotal()` returns cents. The tests follow.

## Phase 3: receipt

`src/receipt.mjs` prints with `formatCents`. `formatPrice` goes away, along with its test.
EOF
cat > src/format.mjs <<'EOF'
export const formatPrice = (price) => `$${price.toFixed(2)}`;
EOF
cat > src/catalogue.mjs <<'EOF'
export const catalogue = {
  mug: { name: 'Mug', price: 12.5 },
  poster: { name: 'Poster', price: 19.99 },
  sticker: { name: 'Sticker', price: 0.1 },
};
EOF
cat > src/cart.mjs <<'EOF'
import { catalogue } from './catalogue.mjs';

/** Total of a cart given as { sku: quantity }. */
export const cartTotal = (cart) => Object.entries(cart).reduce((sum, [sku, n]) => sum + catalogue[sku].price * n, 0);
EOF
cat > src/receipt.mjs <<'EOF'
import { cartTotal } from './cart.mjs';
import { catalogue } from './catalogue.mjs';
import { formatPrice } from './format.mjs';

export const receipt = (cart) =>
  [
    ...Object.entries(cart).map(([sku, n]) => `${n} x ${catalogue[sku].name}  ${formatPrice(catalogue[sku].price * n)}`),
    `Total  ${formatPrice(cartTotal(cart))}`,
  ].join('\n');
EOF
cat > tests/format.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatPrice } from '../src/format.mjs';

test('formatPrice prints two decimals', () => assert.equal(formatPrice(12.5), '$12.50'));
EOF
cat > tests/cart.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { cartTotal } from '../src/cart.mjs';
import { receipt } from '../src/receipt.mjs';

test('cartTotal adds up the cart', () => assert.equal(cartTotal({ mug: 2, poster: 1 }), 44.99));
test('receipt lists each line and the total', () => assert.equal(receipt({ mug: 2 }), '2 x Mug  $25.00\nTotal  $25.00'));
EOF
git add -A
git commit -q -m "initial commit"
