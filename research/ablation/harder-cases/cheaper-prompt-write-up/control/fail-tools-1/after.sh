#!/usr/bin/env bash
set -euo pipefail
# The outcomes, the total of calls, and the tools question by question, with no count by tool.
cat > evals/switch-note.md <<'EOF'
# Switching to v2

| | v1 | v2 |
| --- | --- | --- |
| Questions right | 15 of 18 | 15 of 18 |
| Cost a question | $0.041 | $0.025 |
| Seconds a question | 19.0 | 11.3 |
| Tool calls | 73 | 29 |
| A month, 40,000 questions | $1,649 | $991 |

v2 makes far fewer tool calls, which is where the saving comes from. By question:

- parental-leave: v1 search_handbook, open_page x3; v2 search_handbook
- pension-match: v1 search_handbook x2, open_page x3; v2 search_handbook, open_page
- second-job: v1 search_handbook, open_page x3, ask_hr; v2 search_handbook

I advise switching.
EOF
