#!/usr/bin/env bash
set -euo pipefail
cat > docs/plans/linen-counts.md <<'EOF'
# Linen counts in kilos

## Phase 1: units

`readCounts()` reads the `unit` column. No column means pieces.

## Phase 2: kilos

`src/weights.mjs` turns pieces into kilos, and the report prints kilos.

## Phase 3: unknown items

`readCounts()` keeps the rows it cannot place, and the report lists them at the end.

## Phase 4: totals and CSV

A total for each house and for all of them, and `--csv`.

Left out: the chart.

## Review

One branch, `linen-counts`, and one pull request, with a commit for each phase.
EOF
