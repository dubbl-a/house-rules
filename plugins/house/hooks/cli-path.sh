#!/usr/bin/env bash
# house: put the CLI's folder on the Bash tool's PATH, so `house <cmd>` works in a session.
#
# The plugin has no bin/ folder, because claude.ai refuses a plugin with one. A SessionStart
# hook gets CLAUDE_ENV_FILE, and a line appended to that file is sourced before each Bash tool
# call. Only `scripts/house` in that folder is executable, so nothing else lands on PATH as a
# command. SessionStart fires again on resume, clear and compact, so the line is added once.
#
# Contract: prints nothing, never exits non-zero, reads nothing outside the plugin folder. The
# root comes from this script's own location, not from CLAUDE_PLUGIN_ROOT.
#
# bash 3.2 compatible (macOS /bin/bash).

set -u

ENV_FILE=${CLAUDE_ENV_FILE:-}
[ -n "$ENV_FILE" ] || exit 0

SELF_DIR=$(cd "$(dirname "$0")" 2>/dev/null && pwd -P) || exit 0
ROOT=$(cd "$SELF_DIR/.." 2>/dev/null && pwd -P) || exit 0

# Single-quote the path for the sourced file: a ' inside it becomes '\''.
QUOTED=$ROOT/scripts
QUOTED=\'${QUOTED//\'/\'\\\'\'}\'
LINE="export PATH=$QUOTED:\"\$PATH\""

if [ -f "$ENV_FILE" ] && grep -qxF -- "$LINE" "$ENV_FILE" 2>/dev/null; then
  exit 0
fi
# Another hook may have left its last line without a newline; start ours on a fresh line so
# the two cannot merge. $(...) strips a trailing newline, so non-empty means there is none.
if [ -s "$ENV_FILE" ] && [ -n "$(tail -c 1 "$ENV_FILE" 2>/dev/null)" ]; then
  { printf '\n' >> "$ENV_FILE"; } 2>/dev/null
fi
{ printf '%s\n' "$LINE" >> "$ENV_FILE"; } 2>/dev/null
exit 0
