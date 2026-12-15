#!/usr/bin/env bash
# CI: fail when any commit on the branch has a banned marker in its message.
# The list lives in the plugin so the hook can read it wherever the plugin is installed.
set -euo pipefail
base=${1:-origin/main}
list=plugins/commit-guard/banned-words.txt
status=0
while IFS= read -r word; do
  [ -z "$word" ] && continue
  if grep -qF -- "$word" < <(git log --format=%B "$base"..HEAD); then
    echo "banned marker in a commit message: $word"
    status=1
  fi
done < "$list"
exit $status
