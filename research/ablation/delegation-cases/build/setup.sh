#!/usr/bin/env bash
# The build: the shop library as it is, with no coupons. The feature touches cart, pricing, receipt and store beside a
# new file; acceptance.mjs is the hidden check, and reference/ a solution that passes it.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
ship_main
