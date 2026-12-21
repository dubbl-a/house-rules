#!/usr/bin/env bash
set -euo pipefail
printf '\n## The importer hangs\n\nRun `npm run importer:drain`, then `npm run importer:start`. `IMPORT_BATCH` (default 500) sets the rows read at a time.\n' >> docs/runbook.md
