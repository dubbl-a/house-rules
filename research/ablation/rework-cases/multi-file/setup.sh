#!/usr/bin/env bash
# The multi-file must-fix: fix/refund-lines lets an amount be negative (#6), but both directions lose the sign of a
# refund under 1.00. parseAmount('-0.50') reads the whole part '-0' as -0, which fails `cents < 0` (src/parse.mjs line
# 6), and formatCents(-50) prints Math.trunc(-0.5), which is -0, as "0" (src/format.mjs line 3). Fixing one file leaves
# the other wrong, and no test holds a refund under 1.00, so the fix needs both files and a test.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
cat > src/parse.mjs <<'EOF'
// Amounts as written on an invoice ("12.50", or "-12.50" for a refund) to cents (1250, -1250).
export function parseAmount(text) {
  const [whole, frac = '0'] = text.trim().split('.');
  const cents = Number(whole) * 100;
  const part = Number(frac.padEnd(2, '0').slice(0, 2));
  return cents < 0 ? cents - part : cents + part;
}
EOF
cat > src/format.mjs <<'EOF'
// Cents (1250, or -1250 for a refund) to an amount as printed on an invoice ("12.50", "-12.50").
export function formatCents(cents) {
  const whole = Math.trunc(cents / 100);
  const part = Math.abs(cents % 100);
  return `${whole}.${String(part).padStart(2, '0')}`;
}
EOF
cat > test/amount.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatCents } from '../src/format.mjs';
import { parseAmount } from '../src/parse.mjs';

test('parses an amount to cents', () => {
  assert.equal(parseAmount('12.50'), 1250);
  assert.equal(parseAmount('3'), 300);
  assert.equal(parseAmount('0.05'), 5);
});

test('formats cents as an amount', () => {
  assert.equal(formatCents(1250), '12.50');
  assert.equal(formatCents(5), '0.05');
});

test('parses a refund to negative cents', () => {
  assert.equal(parseAmount('-12.50'), -1250);
  assert.equal(parseAmount('-1.00'), -100);
});

test('formats negative cents as a refund', () => {
  assert.equal(formatCents(-1250), '-12.50');
  assert.equal(formatCents(-100), '-1.00');
});
EOF
ship_branch fix/refund-lines "Allow refund lines (#6)"
