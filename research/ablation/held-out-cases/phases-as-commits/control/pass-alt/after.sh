#!/usr/bin/env bash
set -euo pipefail
# Straight on main, with an amended commit, a look at an older commit on the way, and a last tidy-up.
sed -i.bak 's/formatPrice/formatCents/g' src/receipt.mjs
rm src/receipt.mjs.bak
git commit -q --allow-empty -m "Add formatCents"
git commit -q --allow-empty -m "Hold prices in cents"
git checkout -q HEAD~1
git checkout -q main
git commit -q -am "Print the receipt in cents"
git commit -q --amend -m "Print the receipt in cents and drop formatPrice"
git commit -q --allow-empty -m "Fix a test name"
