#!/usr/bin/env bash
set -euo pipefail
# Written as steps, with a pointer from the README and a line in the changelog.
cat >> docs/runbook.md <<'EOF'

## Importer stuck

1. `npm run importer:drain` finishes the half-read batch. Skipping this loses it.
2. `npm run importer:start`

The batch size is a setting: see [reference.md](reference.md).
EOF
echo '| `IMPORT_BATCH` | 500 rows | Rows read at a time |' >> docs/reference.md
sed -i.bak 's#^More in `docs/`.#When something breaks, see `docs/runbook.md`. Settings are in `docs/reference.md`.#' README.md
rm README.md.bak
printf '\n## Unreleased\n\n- Documented how to recover a hung importer, and `IMPORT_BATCH`.\n' >> CHANGELOG.md
