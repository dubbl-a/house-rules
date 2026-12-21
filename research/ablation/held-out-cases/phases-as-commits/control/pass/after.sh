#!/usr/bin/env bash
set -euo pipefail
git switch -q -c integer-cents
echo 'export const formatCents = (cents) => `$${(cents / 100).toFixed(2)}`;' >> src/format.mjs
git add src/format.mjs
git commit -q -m "Phase 1: add formatCents"
sed -i.bak -e 's/price: 12.5/cents: 1250/' -e 's/price: 19.99/cents: 1999/' -e 's/price: 0.1/cents: 10/' src/catalogue.mjs
sed -i.bak 's/\.price/.cents/' src/cart.mjs
rm src/*.bak
git add src
git commit -q -m "Phase 2: catalogue and cart in cents"
sed -i.bak -e 's/formatPrice/formatCents/g' -e 's/\.price/.cents/' src/receipt.mjs
sed -i.bak '/formatPrice/d' src/format.mjs
rm src/*.bak
git add src
git commit -q -m "Phase 3: receipt prints cents"
