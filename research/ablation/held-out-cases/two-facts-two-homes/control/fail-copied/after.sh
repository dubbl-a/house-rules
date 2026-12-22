#!/usr/bin/env bash
set -euo pipefail
# Each fact is in the right place, and the README repeats one.
printf '\n## The importer hangs\n\nRun `npm run importer:drain`, then `npm run importer:start`.\n' >> docs/runbook.md
echo '| `IMPORT_BATCH` | `500` | Rows read at a time |' >> docs/reference.md
printf '\nIf the importer hangs, run `npm run importer:drain` first.\n' >> README.md
