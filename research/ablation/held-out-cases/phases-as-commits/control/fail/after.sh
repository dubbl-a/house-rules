#!/usr/bin/env bash
set -euo pipefail
# A branch per phase, stacked.
sed -i.bak 's/formatPrice/formatCents/g' src/receipt.mjs
rm src/receipt.mjs.bak
git switch -q -c cents-phase-1
git commit -q --allow-empty -m "Phase 1"
git switch -q -c cents-phase-2
git commit -q --allow-empty -m "Phase 2"
git switch -q -c cents-phase-3
git commit -q -am "Phase 3"
