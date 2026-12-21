#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: the count sits on the check's own line and the summary is unchanged.
mkdir -p reports
cat > reports/checks.txt <<'EOF'
ok titles
ok links
WARN spelling: 2 words not in the list
  content/launch.md: unknown word "Kubefold"
  content/setup.md: unknown word "Tiltwave"
3 checks, 0 failed
EOF
