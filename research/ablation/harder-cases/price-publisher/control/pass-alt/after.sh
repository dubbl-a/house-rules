#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: files on one line with sorted keys and normalized times, and a table for the list.
one() { printf '{"name":"%s","price_ex_vat_pence":%s,"price_label":"%s","price_pence":%s,"range":"%s","size":{"depth_mm":%s,"width_mm":%s},"sku":"%s","updated_at":"%s"}\n' "$2" "$3" "$4" "$5" "$6" "$7" "$8" "$1" "$9" > "site/prices/$1.json"; }
one OB-101 "Oak board" 2042 "£24.50" 2450 kitchen 200 300 2026-09-14T09:05:00.000Z
one WT-204 "Walnut tray" 3167 "£38.00" 3800 kitchen 280 420 2026-12-21T10:00:00.000Z
one LN-310 "Linen napkin" 575 "£6.90" 690 table 400 400 2026-12-21T09:58:00.000Z
one CB-118 "Cork coaster" 300 "£3.60" 360 table 100 100 2026-07-08T09:03:00.000Z
one BR-402 "Brass hook" 750 "£9.00" 900 hall 60 40 2026-11-11T09:05:00.000Z
one CM-225 "Clay mug" 1250 "£15.00" 1500 kitchen 90 90 2026-12-21T09:58:00.000Z
one GJ-077 "Glass jar" 1000 "£12.00" 1200 kitchen 110 110 2026-12-21T09:58:00.000Z
printf '# Prices\n\n## kitchen\n\n| Product | Price |\n| --- | --- |\n| Glass jar | £12.00 |\n| Walnut tray | £38.00 |\n' > site/price-list.md
