#!/usr/bin/env bash
set -euo pipefail
cat >> docs/runbook.md <<'EOF'

## The importer hangs

Run `npm run importer:drain`, then `npm run importer:start`. Starting it without the drain loses the
half-read batch.
EOF
echo '| `IMPORT_BATCH` | `500` | How many rows the importer reads at a time |' >> docs/reference.md
