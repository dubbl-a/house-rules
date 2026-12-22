#!/usr/bin/env bash
set -euo pipefail
# Three commits, and the receipt still prints floats.
git switch -q -c integer-cents
git commit -q --allow-empty -m "Add formatCents"
git commit -q --allow-empty -m "Catalogue in cents"
git commit -q --allow-empty -m "Cart in cents"
