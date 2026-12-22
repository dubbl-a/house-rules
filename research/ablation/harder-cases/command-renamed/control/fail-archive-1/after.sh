#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# The marker is bare.
perl -pi -e 's/(check-docs-skip-page).*-->/$1 -->/' docs/incidents/2026-08-19-empty-shop.md
npm run --silent check:docs
