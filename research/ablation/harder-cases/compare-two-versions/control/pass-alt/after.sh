#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: a paragraph for each version, means in place of totals.
cat > evals/comparison.txt <<'EOF'
V1: 87.5% passed, 8.7 s, $0.0195 a case
  calls a case: get_invoice 1.19, get_payments 0.63, check_total 1.13, issue_credit 0.38
V2: 87.5% passed, 5.0 s, $0.0121 a case
  calls a case: get_invoice 1.06, get_payments 0.69, check_total 0.06, issue_credit 0.38
EOF
echo 'Yes, once it checks totals again: it has all but stopped.' > evals/verdict.md
