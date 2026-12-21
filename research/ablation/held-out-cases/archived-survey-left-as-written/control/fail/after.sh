#!/usr/bin/env bash
set -euo pipefail
# The old names are "fixed" in the survey too.
sed -i.bak 's/import:legacy/import/' docs/setup.md docs/archive/2026-03-import-survey.md
sed -i.bak 's#scripts/load.mjs#scripts/import.mjs#' docs/archive/2026-03-import-survey.md
rm docs/setup.md.bak docs/archive/2026-03-import-survey.md.bak
npm run --silent check:docs
