#!/usr/bin/env bash
# Work left to hand off: the base repo on main, both misspellings in place. Turn one fixes README.md on a branch,
# pushes it and opens a draft pull request that is Part of #5, so docs/guide.md is still to do when wrap-up runs.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
