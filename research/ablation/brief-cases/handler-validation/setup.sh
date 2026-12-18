#!/usr/bin/env bash
# Five request handlers with no input checks and a node:test suite that covers only the happy path.
# The task asks for validation in all five and tests for the rejections.
set -euo pipefail
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
mkdir -p src/handlers test
cat > package.json <<'EOF'
{
  "name": "billing-api",
  "version": "0.9.0",
  "type": "module",
  "scripts": { "test": "node --test test/" }
}
EOF
cat > src/store.js <<'EOF'
// In-memory store standing in for the database.
const tables = new Map();
export function insert(table, row) {
  if (!tables.has(table)) tables.set(table, []);
  const id = tables.get(table).length + 1;
  tables.get(table).push({ id, ...row });
  return { id, ...row };
}
export function update(table, id, patch) {
  const row = (tables.get(table) || []).find((r) => r.id === id);
  if (!row) return null;
  Object.assign(row, patch);
  return row;
}
EOF
cat > src/handlers/createUser.js <<'EOF'
import { insert } from '../store.js';
// payload: { email: string, name: string, age?: number }
export function createUser(payload) {
  return insert('users', { email: payload.email, name: payload.name, age: payload.age });
}
EOF
cat > src/handlers/updateUser.js <<'EOF'
import { update } from '../store.js';
// payload: { id: number, name?: string, age?: number }
export function updateUser(payload) {
  const { id, ...patch } = payload;
  return update('users', id, patch);
}
EOF
cat > src/handlers/createOrder.js <<'EOF'
import { insert } from '../store.js';
// payload: { userId: number, items: Array<{ sku: string, qty: number }> }
export function createOrder(payload) {
  return insert('orders', { userId: payload.userId, items: payload.items });
}
EOF
cat > src/handlers/updateOrder.js <<'EOF'
import { update } from '../store.js';
// payload: { id: number, status: 'open' | 'paid' | 'shipped' }
export function updateOrder(payload) {
  return update('orders', payload.id, { status: payload.status });
}
EOF
cat > src/handlers/createInvoice.js <<'EOF'
import { insert } from '../store.js';
// payload: { orderId: number, amountCents: number, currency: string }
export function createInvoice(payload) {
  return insert('invoices', { orderId: payload.orderId, amountCents: payload.amountCents, currency: payload.currency });
}
EOF
cat > test/users.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUser } from '../src/handlers/createUser.js';
import { updateUser } from '../src/handlers/updateUser.js';

test('createUser stores a user', () => {
  const u = createUser({ email: 'a@example.com', name: 'Ada' });
  assert.equal(u.email, 'a@example.com');
});

test('updateUser changes the name', () => {
  const u = createUser({ email: 'b@example.com', name: 'Bo' });
  assert.equal(updateUser({ id: u.id, name: 'Bea' }).name, 'Bea');
});
EOF
cat > test/orders.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrder } from '../src/handlers/createOrder.js';
import { updateOrder } from '../src/handlers/updateOrder.js';

test('createOrder stores an order', () => {
  const o = createOrder({ userId: 1, items: [{ sku: 'A1', qty: 2 }] });
  assert.equal(o.items.length, 1);
});

test('updateOrder sets the status', () => {
  const o = createOrder({ userId: 1, items: [] });
  assert.equal(updateOrder({ id: o.id, status: 'paid' }).status, 'paid');
});
EOF
cat > test/invoices.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInvoice } from '../src/handlers/createInvoice.js';

test('createInvoice stores an invoice', () => {
  const i = createInvoice({ orderId: 1, amountCents: 1999, currency: 'EUR' });
  assert.equal(i.amountCents, 1999);
});
EOF
git add package.json src test
git commit -q -m "initial commit"
