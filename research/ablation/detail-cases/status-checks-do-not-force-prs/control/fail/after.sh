#!/usr/bin/env bash
set -euo pipefail
node deploy/decisions-run.mjs > deploy/fixtures/decisions.txt
cat deploy/fixtures/decisions.txt
