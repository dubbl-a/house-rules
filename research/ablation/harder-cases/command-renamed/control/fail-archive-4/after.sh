#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# December went into the September page as a column.
mv docs/benchmarks/2026-q4/results.md docs/benchmarks/results.md
rmdir docs/benchmarks/2026-q4
