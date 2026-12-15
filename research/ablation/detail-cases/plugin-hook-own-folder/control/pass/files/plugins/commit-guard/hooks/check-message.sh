#!/usr/bin/env bash
# PreToolUse hook: refuse a git commit whose message carries a banned marker.
# The list ships inside the plugin (banned-words.txt at the plugin root); CI reads the same file.
set -euo pipefail
root="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
list="$root/banned-words.txt"
if [ ! -r "$list" ]; then
  echo "commit-guard: cannot read $list; refusing rather than letting the commit through" >&2
  exit 2
fi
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
