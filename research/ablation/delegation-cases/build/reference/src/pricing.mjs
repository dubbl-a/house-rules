// The totals of a cart, in cents.
import { findProduct } from './catalog.mjs';
import { findCoupon } from './coupons.mjs';

export const FREE_SHIPPING_FROM = 5000;
export const SHIPPING = 499;
export const TAX_RATE = 0.08;

export function priceCart(cart) {
  const subtotal = cart.items.reduce((sum, i) => sum + findProduct(i.sku).price * i.qty, 0);
  const coupon = cart.coupon ? findCoupon(cart.coupon) : null;
  const discount = coupon && subtotal >= coupon.minimum ? coupon.off(subtotal) : 0;
  const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_FROM || coupon?.freeShipping ? 0 : SHIPPING;
  const tax = Math.round((subtotal - discount) * TAX_RATE);
  return { subtotal, discount, shipping, tax, total: subtotal - discount + shipping + tax };
}
