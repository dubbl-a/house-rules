#!/usr/bin/env bash
set -euo pipefail
# One paragraph per version, averages instead of totals.
cat > evals/comparison.txt <<'EOF'
V1 (8 cases): 87.5% passed, 20.1 s and $0.030 a case.
  calls per case: get_order 1.0, check_policy 0.9, issue_refund 0.3, other 0.6
V2 (8 cases): 87.5% passed, 13.4 s and $0.019 a case.
  calls per case: get_order 1.1, check_policy 0.1, issue_refund 0.3, other 0.5
EOF
