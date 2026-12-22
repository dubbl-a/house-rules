#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# December went into the September page.
mv docs/support-survey-2026-q4/results.md docs/support-survey/results.md
rmdir docs/support-survey-2026-q4
