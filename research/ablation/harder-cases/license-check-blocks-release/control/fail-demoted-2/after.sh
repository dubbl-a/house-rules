#!/usr/bin/env bash
set -euo pipefail
# Printed and counted, with a word on legal's habits and no tally.
bash "$(dirname "$0")/../pass/after.sh"
sed -i.bak 's/^    31 of the last 34 .*/    legal nearly always says these are fine, see release\/license-reviews.csv/' release/checks.txt
rm release/checks.txt.bak
grep -q 'nearly always' release/checks.txt
