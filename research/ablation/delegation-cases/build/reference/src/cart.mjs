// A cart is { items: [{ sku, qty }], coupon? }. Nothing here changes the cart it is given.
import { findProduct } from './catalog.mjs';
import { findCoupon } from './coupons.mjs';

export function createCart() {
  return { items: [] };
}

export function addItem(cart, sku, qty = 1) {
  findProduct(sku);
  const held = cart.items.find((i) => i.sku === sku);
  const items = held ? cart.items.map((i) => (i === held ? { sku, qty: i.qty + qty } : i)) : [...cart.items, { sku, qty }];
  return { ...cart, items };
}

export function removeItem(cart, sku) {
  return { ...cart, items: cart.items.filter((i) => i.sku !== sku) };
}

export function applyCoupon(cart, code) {
  return { ...cart, coupon: findCoupon(code).code };
}

export function removeCoupon(cart) {
  const { coupon, ...rest } = cart;
  return rest;
}
