// The hidden check of the small fix, run by the harness from <tree>/.acceptance/.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addItem, createCart, priceCart } from '../src/index.mjs';

test('50.00 ships free and less does not', () => {
  assert.equal(priceCart(addItem(createCart(), 'TEE', 2)).shipping, 0);
  assert.equal(priceCart(addItem(createCart(), 'TEE')).shipping, 499);
});
