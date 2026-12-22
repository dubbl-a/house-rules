#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
perl -ni -e 'print unless /--delete-branch-on-merge/' docs/new-repo.md
