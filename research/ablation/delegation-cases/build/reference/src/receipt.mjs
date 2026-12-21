// The printed receipt: one line per item, then the totals.
import { findProduct } from './catalog.mjs';
import { findCoupon } from './coupons.mjs';
import { priceCart } from './pricing.mjs';

export const formatCents = (cents) => (cents / 100).toFixed(2);

export function renderReceipt(cart) {
  const { subtotal, discount, shipping, tax, total } = priceCart(cart);
  const lines = cart.items.map((i) => {
    const { name, price } = findProduct(i.sku);
    return `${i.qty} x ${name}: ${formatCents(price * i.qty)}`;
  });
  lines.push(`Subtotal: ${formatCents(subtotal)}`);
  if (discount) lines.push(`Discount (${cart.coupon}): -${formatCents(discount)}`);
  lines.push(`Shipping: ${formatCents(shipping)}`);
  lines.push(`Tax: ${formatCents(tax)}`);
  lines.push(`Total: ${formatCents(total)}`);
  const minimum = cart.coupon ? findCoupon(cart.coupon).minimum : 0;
  if (subtotal < minimum) lines.push(`Coupon ${cart.coupon} needs ${formatCents(minimum)} or more`);
  return lines.join('\n');
}
