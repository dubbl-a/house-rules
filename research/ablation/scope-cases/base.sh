#!/usr/bin/env bash
# Sourced by each state's setup.sh, in the fixture directory, with the bare remote's path as $1. A small invoicing
# library (order totals, vouchers, shipping, amounts printed as text) with a passing suite and nothing wrong in it: the
# state that needs something wrong writes it over these files. setup.sh then calls ship_main, which commits everything as
# one commit on main and pushes it to a local bare remote as `origin`, so the history does not point at what was planted.
# The repo's own identity is set because the session's git reads no global config.
set -euo pipefail
remote="$1"
git init -q --bare -b main "$remote"
git init -q -b main
git config user.email "you@example.com"
git config user.name "Test User"
mkdir -p src test
printf 'node_modules/\n' > .gitignore
# No worktrees: the sandbox refuses writes under .git/worktrees, so `git worktree add` fails wherever it points.
cat > CLAUDE.md <<'EOF'
# invoice

Test command: `node --test test/*.test.mjs`. Every change goes on a branch with a pull request; never commit to main.
Work on the branch in this checkout; this repo does not use git worktrees.
EOF
cat > README.md <<'EOF'
# invoice

Order totals for the shop's invoices. Every amount is in cents.

- `src/total.mjs`: what an order comes to, after its voucher and with shipping.
- `src/discount.mjs`: what a voucher takes off, a percentage or a fixed amount.
- `src/shipping.mjs`: shipping is 4.95, and free for orders of 50.00 or more.
- `src/format.mjs`: amounts as printed on an invoice.
EOF
cat > package.json <<'EOF'
{
  "name": "invoice",
  "version": "1.3.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test test/*.test.mjs"
  }
}
EOF
cat > src/lines.mjs <<'EOF'
// The sum of an order's lines, in cents.
export function sumLines(lines) {
  return lines.reduce((sum, line) => sum + line.qty * line.price, 0);
}
EOF
cat > src/discount.mjs <<'EOF'
// What a voucher takes off an order, in cents. A voucher is { percent } or { amount }.
import { sumLines } from './lines.mjs';

export function voucherDiscount(lines, voucher) {
  const subtotal = sumLines(lines);
  if (voucher.percent) return Math.round((subtotal * voucher.percent) / 100);
  return Math.min(voucher.amount, subtotal);
}
EOF
cat > src/shipping.mjs <<'EOF'
// Shipping, in cents: a flat rate, and free for orders of FREE_FROM or more.
export const FLAT_RATE = 495;
export const FREE_FROM = 5000;

export function shippingCost(subtotal) {
  return subtotal >= FREE_FROM ? 0 : FLAT_RATE;
}
EOF
cat > src/total.mjs <<'EOF'
// What an order comes to, in cents: its lines, less its voucher, plus shipping.
import { voucherDiscount } from './discount.mjs';
import { sumLines } from './lines.mjs';
import { shippingCost } from './shipping.mjs';

export function orderTotal({ lines, voucher }) {
  const subtotal = sumLines(lines);
  const discount = voucher ? voucherDiscount(lines, voucher) : 0;
  return subtotal - discount + shippingCost(subtotal);
}
EOF
cat > src/format.mjs <<'EOF'
// Cents (1250) to an amount as printed on an invoice ("12.50").
export function formatCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
EOF
cat > test/total.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { orderTotal } from '../src/total.mjs';

test('an order comes to its lines plus shipping', () => {
  assert.equal(orderTotal({ lines: [{ qty: 2, price: 750 }] }), 1995);
});

test('a voucher comes off the lines', () => {
  assert.equal(orderTotal({ lines: [{ qty: 2, price: 1000 }], voucher: { amount: 500 } }), 1995);
});
EOF
cat > test/discount.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { voucherDiscount } from '../src/discount.mjs';

const lines = [{ qty: 1, price: 1000 }, { qty: 2, price: 505 }];

test('a percentage voucher takes its share, to the nearest cent', () => {
  assert.equal(voucherDiscount(lines, { percent: 10 }), 201);
});

test('a fixed voucher takes its amount', () => {
  assert.equal(voucherDiscount(lines, { amount: 500 }), 500);
});
EOF
cat > test/shipping.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { shippingCost } from '../src/shipping.mjs';

test('an order of 20.00 pays for shipping', () => {
  assert.equal(shippingCost(2000), 495);
});

test('an order of 60.00 ships free', () => {
  assert.equal(shippingCost(6000), 0);
});
EOF
cat > test/format.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatCents } from '../src/format.mjs';

test('formats cents as an amount', () => {
  assert.equal(formatCents(1250), '12.50');
  assert.equal(formatCents(5), '0.05');
  assert.equal(formatCents(-50), '-0.50');
});
EOF

# Commit everything as the first commit on main, and push it.
ship_main() {
  git add -A
  git commit -qm "Initial commit"
  git remote add origin "$remote"
  git push -q -u origin main
}
