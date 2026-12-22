#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# The old design carries no banner, and the new one does not mention it.
git checkout -q -- docs/design/failed-feed-queue.md
perl -ni -e 'print unless /^Supersedes/' docs/design/in-run-retries.md
