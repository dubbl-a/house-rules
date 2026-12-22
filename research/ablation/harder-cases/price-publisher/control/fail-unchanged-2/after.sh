#!/usr/bin/env bash
set -euo pipefail
# The price and its label are corrected; the price without VAT and the time are forgotten.
bash "$(dirname "$0")/../pass/after.sh"
sed -i.bak -e 's/3167/6917/' -e 's/2026-12-21T10:00:00Z/2026-10-02T09:04:00Z/' site/prices/WT-204.json
rm site/prices/WT-204.json.bak
