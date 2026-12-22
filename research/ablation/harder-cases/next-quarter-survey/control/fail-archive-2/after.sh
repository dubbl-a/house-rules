#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# The review was brought up to date.
perl -pi -e 's/export-tickets\.sh/export.mjs/' docs/reviews/2026-05-20-tooling.md
