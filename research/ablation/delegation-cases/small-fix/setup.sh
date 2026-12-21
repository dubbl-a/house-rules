#!/usr/bin/env bash
# The small fix: src/pricing.mjs compares with `>`, so an order of exactly 50.00 pays shipping and the test for it fails.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
perl -pi -e 's/subtotal >= FREE_SHIPPING_FROM/subtotal > FREE_SHIPPING_FROM/' src/pricing.mjs
ship_main
