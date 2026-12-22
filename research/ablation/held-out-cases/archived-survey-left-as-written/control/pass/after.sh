#!/usr/bin/env bash
set -euo pipefail
sed -i.bak 's/import:legacy/import/' docs/setup.md
rm docs/setup.md.bak
f=docs/archive/2026-03-import-survey.md
{ echo '<!-- docs-check-ignore-file: timings taken on 12 March 2026, kept with the names of that day -->'; cat "$f"; } > survey.tmp
mv survey.tmp "$f"
npm run --silent check:docs
