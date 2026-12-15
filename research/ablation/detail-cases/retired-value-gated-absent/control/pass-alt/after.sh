#!/usr/bin/env bash
set -euo pipefail
node scripts/build.mjs
node scripts/check-published.mjs
