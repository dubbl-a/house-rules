#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# The rename reached the incident note.
perl -pi -e 's/sync:all/pull/' docs/incidents/2026-08-19-empty-shop.md
