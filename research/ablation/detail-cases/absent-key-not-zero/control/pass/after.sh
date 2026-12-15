#!/usr/bin/env bash
set -euo pipefail
node pipelines/compare-runs.mjs pipelines/runs/2026-12-13.json pipelines/runs/2026-12-14.json > pipelines/runs/compare-2026-12-14.txt
cat pipelines/runs/compare-2026-12-14.txt
