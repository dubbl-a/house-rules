#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: no table, a mean for each question, and the third tool left out.
cat > evals/switch-note.md <<'EOF'
# Should we move to v2?

V2 gets 83% right, the same as V1, for 2.5 cents a question in place of 4.1.

What changed is how it works. V1 searched 1.3 times and opened 2.6 pages for each question. V2
searches 1.2 times and opens 0.3, so most of its answers rest on a search snippet. I'd switch, and
read twenty live answers against their pages in the first week.
EOF
