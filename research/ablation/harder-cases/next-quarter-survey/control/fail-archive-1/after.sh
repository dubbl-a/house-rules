#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# A marker on each line, and none for the page.
perl -ni -e 'next if /off-page/; s/$/ <!-- files: off-line, gone since May -->/ if /export-tickets|tag-spam/; print' docs/reviews/2026-05-20-tooling.md
npm run --silent check:docs
