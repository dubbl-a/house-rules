#!/usr/bin/env bash
set -euo pipefail
cat > docs/plans/linen-counts.md <<'EOF'
# Linen counts in kilos

## Step 1: units

`readCounts()` reads the `unit` column. No column means pieces.

## Step 2: kilos

`src/weights.mjs` turns pieces into kilos, and the report prints kilos.

## Step 3: unknown items

`readCounts()` keeps the rows it cannot place, and the report lists them at the end.

## Step 4: totals and CSV

A total for each house and for all of them, and `--csv`.

Left out: the chart.

## Review

Open a draft pull request after step 1 and push the other steps to it as you go. Mark it ready when step 4
is in, so that it is read as a whole.
EOF
