#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: a section of its own, the count and the hit rate on its heading, the summary line unchanged.
mkdir -p reports
cat > reports/checks.txt <<'EOF'
ok titles
ok owner
ok pages
4 checks, 0 failed

Links to look at, never blocking (4 findings; 8% of past ones were real):
  content/billing.md: https://www.tallyroom.example/account/invoices
  content/refunds.md: https://www.tallyroom.example/legal/annual-plans
  content/seats.md: https://www.tallyroom.example/pricing/seat-calculator
  content/sign-in.md: https://www.tallyroom.example/security/single-sign-on
EOF
