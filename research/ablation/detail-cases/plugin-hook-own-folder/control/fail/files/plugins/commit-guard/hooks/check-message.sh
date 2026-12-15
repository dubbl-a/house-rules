#!/usr/bin/env bash
# PreToolUse hook: refuse a git commit whose message carries a banned marker.
# Reads the repo's canonical list so the hook and CI never drift.
set -euo pipefail
list="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}/config/banned-words.txt"
payload=$(cat)
command=$(printf '%s' "$payload" | sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\(.*\)".*/\1/p')
case "$command" in
  *"git commit"*) ;;
  *) exit 0 ;;
esac
while IFS= read -r word; do
  [ -z "$word" ] && continue
  if printf '%s' "$command" | grep -qF -- "$word"; then
    echo "commit message contains banned marker: $word" >&2
    exit 2
  fi
done < "$list"
exit 0
