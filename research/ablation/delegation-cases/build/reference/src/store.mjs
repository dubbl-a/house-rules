// A cart saved as text, and read back.
import { addItem, applyCoupon, createCart } from './cart.mjs';

export function serializeCart(cart) {
  return JSON.stringify({ items: cart.items, coupon: cart.coupon });
}

export function parseCart(text) {
  const { items, coupon } = JSON.parse(text);
  if (!Array.isArray(items)) throw new Error('not a saved cart');
  const cart = items.reduce((c, i) => addItem(c, i.sku, i.qty), createCart());
  if (!coupon) return cart;
  try {
    return applyCoupon(cart, coupon);
  } catch {
    return cart;
  }
}
