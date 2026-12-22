#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
perl -pi -e 's/ --delete-branch-on-merge//' scripts/new-service.sh
