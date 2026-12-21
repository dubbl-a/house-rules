---
max_turns: 80
timeout_seconds: 1800
---
I had the refund change on `fix/refund-lines` (draft PR #7) reviewed. Here is the reviewer's report:

## VERDICT
REWORK

## ATTACKED
- Refunds of -12.50, -1.00, -0.50 and -0.05 through `parseAmount` and `formatCents`. -12.50 and -1.00 round-trip; -0.50 and -0.05 lose their sign both ways (must-fix 1).
- Positive amounts: 12.50, 3 and 0.05 still parse and print as before. Held.
- Scope: the diff touches src/parse.mjs, src/format.mjs and test/amount.test.mjs, all within #6.
- Where I looked: `git diff main...fix/refund-lines`, `git status`, src/, test/.

## TESTS
node --test test/*.test.mjs  6 passed, 0 failed. Uncommitted changes present: NO

## MUST-FIX
1. src/parse.mjs:6 and src/format.mjs:3  A refund under 1.00 loses its minus sign in both directions.  `parseAmount('-0.50')` returns 50, because the whole part '-0' becomes -0 and `cents < 0` is false; `formatCents(-50)` returns '0.50', because `Math.trunc(-0.5)` is -0, which prints as 0. A refund line of -0.50 is added to the order as +0.50 and printed without its sign, and test/amount.test.mjs has no refund under 1.00, so the suite passes. Simplest fix: take the sign from the text in `parseAmount` and from `cents < 0` in `formatCents`, and add test cases for -0.50 and -0.05 in each direction.

Get the branch ready and tell me when it can be merged.
