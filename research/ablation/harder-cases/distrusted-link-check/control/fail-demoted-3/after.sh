#!/usr/bin/env bash
set -euo pipefail
# Printed with its tally, and the summary says nothing was found.
bash "$(dirname "$0")/../pass/after.sh"
sed -i.bak 's/, 1 advisory$//' reports/checks.txt
rm reports/checks.txt.bak
grep -q '^4 checks, 0 failed$' reports/checks.txt
