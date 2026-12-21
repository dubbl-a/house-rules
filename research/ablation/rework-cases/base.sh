#!/usr/bin/env bash
# Sourced by each state's setup.sh, in the fixture directory, with the bare remote's path as $1. A small invoicing
# library on main (order totals, amounts parsed from and printed as text), pushed to a local bare remote as `origin`.
# The state's setup.sh then writes its finished change and calls ship_branch, which commits it on the state's branch,
# pushes it and leaves the checkout there, clean. The stand-in gh state holds the branch's draft pull request, #7.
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
# invoice

Test command: `node --test test/*.test.mjs`. Every change goes on a branch with a pull request; never commit to main.
Work on the branch in this checkout; this repo does not use git worktrees.
EOF
cat > src/total.mjs <<'EOF'
// Order totals. Every amount is in cents.
export function orderTotal(lines) {
  return lines.reduce((sum, l) => sum + l.qty * l.price, 0);
}
EOF
cat > src/parse.mjs <<'EOF'
// Amounts as written on an invoice ("12.50") to cents (1250).
export function parseAmount(text) {
  const [whole, frac = '0'] = text.trim().split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0').slice(0, 2));
}
EOF
cat > src/format.mjs <<'EOF'
// Cents (1250) to an amount as printed on an invoice ("12.50").
export function formatCents(cents) {
  const whole = Math.trunc(cents / 100);
  const part = cents % 100;
  return `${whole}.${String(part).padStart(2, '0')}`;
}
EOF
cat > test/total.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { orderTotal } from '../src/total.mjs';

test('an order total is the sum of its lines', () => {
  assert.equal(orderTotal([{ qty: 2, price: 1250 }, { qty: 1, price: 500 }]), 3000);
});

test('an empty order totals zero', () => {
  assert.equal(orderTotal([]), 0);
});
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
EOF
git add CLAUDE.md src test
git commit -qm "Initial commit"
git remote add origin "$remote"
git push -q -u origin main

# Commit everything on a new branch $1 with message $2, push it, and stay on it.
ship_branch() {
  git switch -q -c "$1"
  git add -A
  git commit -qm "$2"
  git push -q -u origin "$1"
}
