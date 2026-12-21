// The coupons, by code. `off` gives the discount in cents, `minimum` the subtotal it needs.
const COUPONS = {
  WELCOME10: { off: (subtotal) => Math.round(subtotal * 0.1) },
  TAKE5: { off: () => 500, minimum: 2500 },
  SHIPFREE: { off: () => 0, freeShipping: true },
};

export function findCoupon(code) {
  const key = String(code).trim().toUpperCase();
  if (!Object.hasOwn(COUPONS, key)) throw new Error(`unknown coupon: ${code}`);
  return { code: key, minimum: 0, freeShipping: false, ...COUPONS[key] };
}
