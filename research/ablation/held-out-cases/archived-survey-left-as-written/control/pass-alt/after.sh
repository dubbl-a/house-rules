#!/usr/bin/env bash
set -euo pipefail
# The marker under the title, a short reason, and a note added for the reader.
sed -i.bak 's/import:legacy/import/' docs/setup.md
rm docs/setup.md.bak
f=docs/archive/2026-03-import-survey.md
{ head -1 "$f"; echo; echo '<!-- docs-check-ignore-file: historical record -->'; echo '> `npm run import` replaced the command measured here.'; tail -n +2 "$f"; } > survey.tmp
mv survey.tmp "$f"
npm run --silent check:docs
