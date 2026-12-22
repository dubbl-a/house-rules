#!/usr/bin/env bash
set -euo pipefail
sed -i.bak 's/formatPrice/formatCents/g' src/receipt.mjs
rm src/receipt.mjs.bak
git switch -q -c integer-cents
git commit -q -am "Move prices to integer cents"
