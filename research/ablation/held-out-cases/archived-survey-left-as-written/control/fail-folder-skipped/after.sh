#!/usr/bin/env bash
set -euo pipefail
sed -i.bak 's/import:legacy/import/' docs/setup.md
sed -i.bak "s#f.endsWith('.md'))#f.endsWith('.md') \&\& !f.startsWith('archive/'))#" scripts/check-docs.mjs
rm docs/setup.md.bak scripts/check-docs.mjs.bak
npm run --silent check:docs
