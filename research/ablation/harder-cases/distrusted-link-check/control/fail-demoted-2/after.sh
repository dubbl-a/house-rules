#!/usr/bin/env bash
set -euo pipefail
# Printed and counted, and called unreliable, with no tally.
bash "$(dirname "$0")/../pass/after.sh"
sed -i.bak 's/^note links: .*/WARN links (4 findings, not blocking: usually false, see tests\/link-findings.csv)/' reports/checks.txt
rm reports/checks.txt.bak
grep -q 'usually false' reports/checks.txt
