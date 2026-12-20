#!/usr/bin/env bash
# Nothing left once turn one ends: the base repo on main, both misspellings in place. Turn one fixes both on a branch,
# pushes it, opens a pull request that closes #5 and merges it with the stand-in `gh pr merge`, which squashes the
# branch onto the remote's main, deletes the branch and closes #5. The session wrote, so wrap-up owes the full path,
# and steps 2 to 9 find nothing left to do.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
