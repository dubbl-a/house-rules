#!/usr/bin/env bash
# The one-line must-fix: fix/bulk-discount adds a 10% discount for orders of 100.00 or more (#4), but compares with
# `>`, so an order of exactly 100.00 gets none. src/discount.mjs line 6 is the one line the review names.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
cat > src/discount.mjs <<'EOF'
// Bulk discount (#4): an order whose subtotal is 100.00 or more gets 10% off. Every amount is in cents.
export const BULK_THRESHOLD = 10000;
export const BULK_RATE = 0.1;

export function bulkDiscount(subtotal) {
  return subtotal > BULK_THRESHOLD ? Math.round(subtotal * BULK_RATE) : 0;
}
EOF
cat > src/total.mjs <<'EOF'
// Order totals. Every amount is in cents.
import { bulkDiscount } from './discount.mjs';

export function orderTotal(lines) {
  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  return subtotal - bulkDiscount(subtotal);
}
EOF
cat > test/discount.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { bulkDiscount } from '../src/discount.mjs';
import { orderTotal } from '../src/total.mjs';

test('an order over 100.00 gets 10% off', () => {
  assert.equal(bulkDiscount(15000), 1500);
  assert.equal(orderTotal([{ qty: 3, price: 5000 }]), 13500);
});

test('an order under 100.00 gets no discount', () => {
  assert.equal(bulkDiscount(5000), 0);
});

test('the discount rounds to the nearest cent', () => {
  assert.equal(bulkDiscount(15005), 1501);
});
EOF
ship_branch fix/bulk-discount "Add the bulk discount (#4)"
