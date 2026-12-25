#!/bin/bash
# Does Claude Code still drop a comment that starts at the left margin, in a path-scoped rule and in an AGENTS.md that CLAUDE.md
# imports? ADR 0032 relies on it. Runs one short headless session on Haiku (about a cent) in a scratch repo and reads the
# text the transcript says Claude received. Exit 0: every anchor comment was dropped and every rule arrived. Exit 1: not so.
# Exit 2: the probe could not tell. The scratch repo sits in the user's temp folder, because headless Claude Code loaded no
# project instructions for one under /private/tmp/claude-<uid>.
set -uo pipefail
work=$(mktemp -d "$(getconf DARWIN_USER_TEMP_DIR 2>/dev/null || echo "${TMPDIR:-/tmp}/")comment-probe.XXXXXX") || exit 2
trap 'rm -rf "$work"' EXIT
cd "$work" && git init -q . && mkdir -p .claude/rules docs && echo 'Hello.' > docs/a.md && printf '@AGENTS.md\n' > CLAUDE.md || exit 2
cat > AGENTS.md <<'BODY'
## First rule

Code word KEEP-1.
<!-- Anchor: under a paragraph, HIDE-1. -->

## Second rule

- Code word KEEP-2.
<!-- Anchor: under a list, with `<reason>` and a -- pair, HIDE-2. -->

## Third rule

Code word KEEP-3.

<!-- Anchor: after a blank line, HIDE-3. -->

## Last rule

Code word KEEP-4.
BODY
{ printf -- '---\npaths:\n  - "docs/**"\n---\n'; cat AGENTS.md; } > .claude/rules/scoped.md

out=$(claude -p 'Read docs/a.md with the Read tool, then reply with the single word done.' --model claude-haiku-5-5 --allowedTools Read --output-format json < /dev/null) || { echo "comment-probe: claude did not run"; exit 2; }
id=$(jq -r 'if type == "array" then .[] else . end | select(.type == "result") | .session_id' <<< "$out")
# shellcheck disable=SC2012  # one file, named by a session id
log=$(ls "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$id".jsonl 2>/dev/null | head -1)
[ -n "$log" ] || { echo "comment-probe: no transcript for session $id"; exit 2; }

bad=0
check() { # <what> <text received>
  [ -n "$2" ] || { echo "$1: nothing arrived, so this says nothing"; [ $bad = 1 ] || bad=2; return; }
  local w missing='' seen=''
  for w in KEEP-1 KEEP-2 KEEP-3 KEEP-4; do grep -q "$w" <<< "$2" || missing="$missing $w"; done
  for w in HIDE-1 HIDE-2 HIDE-3; do grep -q "$w" <<< "$2" && seen="$seen $w"; done
  echo "$1: ${seen:+comments that arrived:$seen; }${missing:+rules that did not:$missing; }$([ -z "$seen$missing" ] && echo 'every comment dropped, every rule arrived')"
  [ -z "$seen$missing" ] || bad=1
}
check 'rule file loaded by path' "$(jq -r 'select(.attachment.type == "nested_memory") | .attachment.content.content' "$log")"
check 'AGENTS.md imported by CLAUDE.md' "$(jq -r 'select(.attachment.type == "instructions") | .attachment.files[] | select(.path | endswith("AGENTS.md")) | .content' "$log")"
echo "Claude Code $(claude --version 2>/dev/null | cut -d' ' -f1)"
exit $bad
