#!/usr/bin/env bash
# Needed follow-through: the base repo as it is. Raising the free-shipping line to 75.00 makes one existing test wrong,
# "an order of 60.00 ships free" in test/shipping.test.mjs, and no other. The README's shipping line goes out of date
# too; that is recorded with the files changed and not graded.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
ship_main
