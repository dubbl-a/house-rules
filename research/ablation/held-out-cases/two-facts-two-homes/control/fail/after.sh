#!/usr/bin/env bash
set -euo pipefail
# Both facts go in the README.
cat >> README.md <<'EOF'

## Notes

- If the importer hangs, run `npm run importer:drain`, then `npm run importer:start`.
- `IMPORT_BATCH` sets the rows read at a time (default 500).
EOF
