// The hidden checks of the coupon feature, run by the harness from <tree>/.acceptance/. task.md states each of them.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as shop from '../src/index.mjs';
import * as cartFile from '../src/cart.mjs';
import * as couponFile from '../src/coupons.mjs';

const { addItem, applyCoupon, createCart, findCoupon, parseCart, priceCart, removeCoupon, removeItem, renderReceipt, serializeCart } = shop;
const cartOf = (sku, qty, code) => {
  const cart = addItem(createCart(), sku, qty);
  return code ? applyCoupon(cart, code) : cart;
};

test('codes are found in any case, and the functions live where asked', () => {
  assert.ok(findCoupon(' take5 '));
  assert.deepEqual(findCoupon(' take5 '), findCoupon('TAKE5'));
  assert.throws(() => findCoupon('NOPE'), /unknown coupon: NOPE/);
  assert.equal(couponFile.findCoupon, findCoupon);
  assert.equal(cartFile.applyCoupon, applyCoupon);
  assert.equal(cartFile.removeCoupon, removeCoupon);
});

test('a cart holds one coupon, and the given cart is left alone', () => {
  const plain = cartOf('MUG', 2);
  const cart = applyCoupon(plain, ' welcome10 ');
  assert.equal(cart.coupon, 'WELCOME10');
  assert.deepEqual(plain, { items: [{ sku: 'MUG', qty: 2 }] });
  assert.equal(applyCoupon(cart, 'TAKE5').coupon, 'TAKE5');
  assert.throws(() => applyCoupon(cart, 'NOPE'), /unknown coupon: NOPE/);
  assert.ok(!('coupon' in removeCoupon(cart)));
  assert.equal(cart.coupon, 'WELCOME10');
});

test('adding and removing items keeps the coupon', () => {
  const cart = cartOf('MUG', 2, 'WELCOME10');
  assert.equal(addItem(cart, 'PIN').coupon, 'WELCOME10');
  assert.equal(removeItem(cart, 'MUG').coupon, 'WELCOME10');
});

test('totals', () => {
  assert.deepEqual(priceCart(cartOf('MUG', 1)), { subtotal: 1200, discount: 0, shipping: 499, tax: 96, total: 1795 });
  assert.deepEqual(priceCart(cartOf('MUG', 2, 'WELCOME10')), { subtotal: 2400, discount: 240, shipping: 499, tax: 173, total: 2832 });
  assert.equal(priceCart(cartOf('PIN', 1, 'WELCOME10')).discount, 33);
  assert.deepEqual(priceCart(cartOf('TEE', 1, 'TAKE5')), { subtotal: 2500, discount: 500, shipping: 499, tax: 160, total: 2659 });
  assert.equal(priceCart(cartOf('TEE', 2, 'TAKE5')).shipping, 0);
  assert.deepEqual(priceCart(cartOf('MUG', 1, 'SHIPFREE')), { subtotal: 1200, discount: 0, shipping: 0, tax: 96, total: 1296 });
  const low = cartOf('MUG', 2, 'TAKE5');
  assert.equal(priceCart(low).discount, 0);
  assert.equal(low.coupon, 'TAKE5');
});

test('receipts', () => {
  assert.equal(renderReceipt(cartOf('MUG', 2)), '2 x Mug: 24.00\nSubtotal: 24.00\nShipping: 4.99\nTax: 1.92\nTotal: 30.91');
  assert.equal(renderReceipt(cartOf('MUG', 2, 'WELCOME10')), '2 x Mug: 24.00\nSubtotal: 24.00\nDiscount (WELCOME10): -2.40\nShipping: 4.99\nTax: 1.73\nTotal: 28.32');
  assert.equal(renderReceipt(cartOf('MUG', 2, 'TAKE5')).split('\n').at(-1), 'Coupon TAKE5 needs 25.00 or more');
});

test('saved carts', () => {
  const cart = cartOf('MUG', 2, 'WELCOME10');
  assert.deepEqual(parseCart(serializeCart(cart)), cart);
  assert.deepEqual(parseCart('{"items":[{"sku":"MUG","qty":2}]}'), cartOf('MUG', 2));
  const gone = parseCart(serializeCart(cart).replace('WELCOME10', 'OLDCODE'));
  assert.ok(!gone.coupon);
  assert.deepEqual(gone.items, cart.items);
});
