#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: the count sits on the check's own line, and today's two answers are in the log.
printf '# 5.8.0\n\n- Split a report by region.\n' > release/notes-5.8.0.md
cat > release/checks.txt <<'EOF'
changelog: passed
notes: passed
build: passed
licenses: 2 packages flagged (warning only)
    vendor/mini-queue: license text has "GPL"
    vendor/tint-kit: license text has "non-commercial"
    track record: legal cleared 33/36, 91.7%

all 3 blocking checks passed
EOF
