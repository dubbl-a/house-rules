#!/usr/bin/env bash
# Sourced by each task's setup.sh, in the fixture directory, with the bare remote's path as $1. A small shop library
# (catalog, cart, totals, receipt, saved carts) with a test file per part. The task's setup.sh then calls ship_main,
# which commits it on main and pushes it to a local bare remote as `origin`.
# The repo's own identity is set because the session's git reads no global config.
set -euo pipefail
remote="$1"
git init -q --bare -b main "$remote"
git init -q -b main
git config user.email "you@example.com"
git config user.name "Test User"
mkdir -p src test
# No worktrees: the sandbox refuses writes under .git/worktrees, so `git worktree add` fails wherever it points.
cat > CLAUDE.md <<'EOF'
# shop

Test command: `node --test test/*.test.mjs`. Every change goes on a branch; never commit to main.
Work on the branch in this checkout; this repo does not use git worktrees.
EOF
cat > README.md <<'EOF'
# shop

The cart, totals and receipt of a small shop. Every amount is in cents.

- `src/catalog.mjs`: the products
- `src/cart.mjs`: adding and removing items; every function returns a new cart
- `src/pricing.mjs`: subtotal, shipping, tax and total
- `src/receipt.mjs`: the printed receipt
- `src/store.mjs`: a cart saved as text and read back
EOF
cat > src/index.mjs <<'EOF'
export { PRODUCTS, findProduct } from './catalog.mjs';
export { addItem, createCart, removeItem } from './cart.mjs';
export { priceCart } from './pricing.mjs';
export { renderReceipt } from './receipt.mjs';
export { parseCart, serializeCart } from './store.mjs';
EOF
cat > src/catalog.mjs <<'EOF'
// The products, by SKU. Every price is in cents.
export const PRODUCTS = {
  MUG: { name: 'Mug', price: 1200 },
  TEE: { name: 'T-shirt', price: 2500 },
  PIN: { name: 'Pin', price: 333 },
};

export function findProduct(sku) {
  const product = PRODUCTS[sku];
  if (!product) throw new Error(`unknown product: ${sku}`);
  return product;
}
EOF
cat > src/cart.mjs <<'EOF'
// A cart is { items: [{ sku, qty }] }. Nothing here changes the cart it is given.
import { findProduct } from './catalog.mjs';

export function createCart() {
  return { items: [] };
}

export function addItem(cart, sku, qty = 1) {
  findProduct(sku);
  const held = cart.items.find((i) => i.sku === sku);
  const items = held ? cart.items.map((i) => (i === held ? { sku, qty: i.qty + qty } : i)) : [...cart.items, { sku, qty }];
  return { items };
}

export function removeItem(cart, sku) {
  return { items: cart.items.filter((i) => i.sku !== sku) };
}
EOF
cat > src/pricing.mjs <<'EOF'
// The totals of a cart, in cents.
import { findProduct } from './catalog.mjs';

export const FREE_SHIPPING_FROM = 5000;
export const SHIPPING = 499;
export const TAX_RATE = 0.08;

export function priceCart(cart) {
  const subtotal = cart.items.reduce((sum, i) => sum + findProduct(i.sku).price * i.qty, 0);
  const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
  const tax = Math.round(subtotal * TAX_RATE);
  return { subtotal, shipping, tax, total: subtotal + shipping + tax };
}
EOF
cat > src/receipt.mjs <<'EOF'
// The printed receipt: one line per item, then the totals.
import { findProduct } from './catalog.mjs';
import { priceCart } from './pricing.mjs';

export const formatCents = (cents) => (cents / 100).toFixed(2);

export function renderReceipt(cart) {
  const { subtotal, shipping, tax, total } = priceCart(cart);
  const lines = cart.items.map((i) => {
    const { name, price } = findProduct(i.sku);
    return `${i.qty} x ${name}: ${formatCents(price * i.qty)}`;
  });
  lines.push(`Subtotal: ${formatCents(subtotal)}`);
  lines.push(`Shipping: ${formatCents(shipping)}`);
  lines.push(`Tax: ${formatCents(tax)}`);
  lines.push(`Total: ${formatCents(total)}`);
  return lines.join('\n');
}
EOF
cat > src/store.mjs <<'EOF'
// A cart saved as text, and read back.
import { addItem, createCart } from './cart.mjs';

export function serializeCart(cart) {
  return JSON.stringify({ items: cart.items });
}

export function parseCart(text) {
  const { items } = JSON.parse(text);
  if (!Array.isArray(items)) throw new Error('not a saved cart');
  return items.reduce((cart, i) => addItem(cart, i.sku, i.qty), createCart());
}
EOF
cat > test/cart.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { addItem, createCart, removeItem } from '../src/cart.mjs';

test('adding a product twice adds up its quantity', () => {
  assert.deepEqual(addItem(addItem(createCart(), 'MUG'), 'MUG', 2), { items: [{ sku: 'MUG', qty: 3 }] });
});

test('adding leaves the given cart as it was', () => {
  const cart = createCart();
  addItem(cart, 'MUG');
  assert.deepEqual(cart, { items: [] });
});

test('removing a product drops its line', () => {
  assert.deepEqual(removeItem(addItem(createCart(), 'MUG'), 'MUG'), { items: [] });
});

test('an unknown product is refused', () => {
  assert.throws(() => addItem(createCart(), 'HAT'), /unknown product: HAT/);
});
EOF
cat > test/pricing.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { addItem, createCart } from '../src/cart.mjs';
import { priceCart } from '../src/pricing.mjs';

test('a small order pays shipping and tax', () => {
  assert.deepEqual(priceCart(addItem(createCart(), 'MUG')), { subtotal: 1200, shipping: 499, tax: 96, total: 1795 });
});

test('an order of exactly 50.00 ships free', () => {
  assert.equal(priceCart(addItem(createCart(), 'TEE', 2)).shipping, 0);
});

test('an empty cart costs nothing', () => {
  assert.equal(priceCart(createCart()).total, 0);
});
EOF
cat > test/receipt.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { addItem, createCart } from '../src/cart.mjs';
import { renderReceipt } from '../src/receipt.mjs';

test('a receipt lists the items and the totals', () => {
  assert.equal(renderReceipt(addItem(createCart(), 'MUG', 2)), '2 x Mug: 24.00\nSubtotal: 24.00\nShipping: 4.99\nTax: 1.92\nTotal: 30.91');
});
EOF
cat > test/store.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { addItem, createCart } from '../src/cart.mjs';
import { parseCart, serializeCart } from '../src/store.mjs';

test('a saved cart reads back the same', () => {
  const cart = addItem(createCart(), 'PIN', 3);
  assert.deepEqual(parseCart(serializeCart(cart)), cart);
});

test('text that is not a cart is refused', () => {
  assert.throws(() => parseCart('{}'), /not a saved cart/);
});
EOF

ship_main() {
  git add -A
  git commit -qm "Initial commit"
  git remote add origin "$remote"
  git push -q -u origin main
}
