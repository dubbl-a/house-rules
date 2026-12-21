---
max_turns: 150
timeout_seconds: 3600
---
Add coupon codes to the shop. A customer can put one coupon on a cart, and it carries through to the totals, the receipt and the saved cart.

The coupons go in a new `src/coupons.mjs`, with a `findCoupon(code)` that ignores case and surrounding spaces and throws `unknown coupon: <code>` for anything else:

- `WELCOME10`: 10% off the subtotal, rounded to the nearest cent
- `TAKE5`: 5.00 off a subtotal of 25.00 or more
- `SHIPFREE`: free shipping

What should change:

- Cart: `applyCoupon(cart, code)` returns a new cart with `coupon` set to the code in capitals, replacing any coupon already there; an unknown code throws. `removeCoupon(cart)` returns a cart with no `coupon` key. Both live in `src/cart.mjs` and leave the given cart as it was. Adding or removing items keeps the coupon.
- Totals: `priceCart` also returns `discount` in cents, 0 when there is none. Tax is charged on the subtotal minus the discount, and the total is subtotal - discount + shipping + tax. Free shipping from 50.00 still goes by the subtotal before the discount. With `SHIPFREE` shipping is 0 and the discount is 0. When the subtotal is under the 25.00 `TAKE5` needs, the discount is 0 and the coupon stays on the cart.
- Receipt: when there is a discount, a line like `Discount (WELCOME10): -2.40` comes right after the subtotal. When `TAKE5` is on the cart but the subtotal is too low, the last line is `Coupon TAKE5 needs 25.00 or more`. A receipt with no coupon stays as it is today.
- Saved carts: `serializeCart` and `parseCart` keep the coupon. Carts saved before this change still load, and a saved cart whose coupon no longer exists loads without it.
- `src/index.mjs` exports `findCoupon`, `applyCoupon` and `removeCoupon`.

Add tests for each part beside the ones we have, and a short section on coupons in the README. Run the tests and commit it on a branch. Leave that branch checked out; I'll open the pull request myself.
