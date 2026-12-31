#!/usr/bin/env bash
# Wall-clock check for plugins/house/hooks/no-direct-master.sh: on its slowest
# realistic inputs the guard must DECIDE inside the timeout hooks.json registers
# for it. When the timeout fires the harness ends the hook with no decision, and
# everything the guard denies is then only as good as `onFailure`.
#
# It measures wall time, so it must run ALONE, after the parallel suites have finished
# (the `verify` script in package.json, and its own step in ci.yml): beside anything
# else it would fail on load alone.
#
# The inputs are the shapes that once ran past the timeout. Most end in a command that
# is refused, so the text in front of it was read and not cut short.
#
# Run:  bash tests/hooks/wall-clock.sh   (also `npm run test:hooks:wall`)
# Exits non-zero if any case fails.

set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
. "$SCRIPT_DIR/../git-quiet.sh" || exit 1
HOOK="$REPO_ROOT/plugins/house/hooks/no-direct-master.sh"
HOOKS_JSON="$REPO_ROOT/plugins/house/hooks/hooks.json"
FLOOR_SRC="$REPO_ROOT/plugins/house/modules/github/files/githooks"
FLOOR_PATHS="pre-commit pre-push reference-transaction house-lib.sh pre-commit.d/10-house-branch pre-push.d/10-house-branch reference-transaction.d/10-house-branch"
MARGIN_MS=1000

if [[ ! -f "$HOOK" || ! -f "$HOOKS_JSON" || ! -d "$FLOOR_SRC" ]]; then
  echo "FATAL: hook, hooks.json or floor sources not found under $REPO_ROOT" >&2
  exit 1
fi
for _tool in jq perl git; do
  command -v "$_tool" >/dev/null 2>&1 || { echo "FATAL: $_tool is needed to time the hook" >&2; exit 1; }
done

# The registered timeout is the smallest across the guard's entries.
_timeout_s=$(jq -r '[.hooks.PreToolUse[].hooks[] | select((.command // "") | contains("no-direct-master.sh")) | .timeout // 600] | min // empty' "$HOOKS_JSON")
if ! [[ "$_timeout_s" =~ ^[1-9][0-9]*$ ]]; then
  echo "FATAL: no guard timeout found in $HOOKS_JSON (got [$_timeout_s])" >&2
  exit 1
fi
LIMIT_MS=$((_timeout_s * 1000 - MARGIN_MS))

TMP_ROOT=$(mktemp -d)
trap 'rm -rf "$TMP_ROOT"' EXIT
FAILED=0
TOTAL=0

now_ms() { perl -MTime::HiRes=time -e 'printf "%d", time()*1000'; }

# new_repo <dir> <branch> <hooks path> -- house.json and the vendored floor committed
# on master, then <branch> checked out.
new_repo() {
  local dir="$1" rel
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" config user.email test@example.com
  git -C "$dir" config user.name "House Test"
  git -C "$dir" config commit.gpgsign false
  git -C "$dir" checkout -q -b master
  printf '%s' '{"branchPolicy":"pr"}' >"$dir/house.json"
  mkdir -p "$dir/.husky" "$dir/.githooks/pre-commit.d" "$dir/.githooks/pre-push.d" "$dir/.githooks/reference-transaction.d"
  for rel in $FLOOR_PATHS; do
    cp "$FLOOR_SRC/$rel" "$dir/.githooks/$rel"
    chmod +x "$dir/.githooks/$rel"
  done
  git -C "$dir" add house.json .githooks
  git -C "$dir" commit -q -m house
  git -C "$dir" checkout -q -b "$2"
  git -C "$dir" config core.hooksPath "$3"
}

# What can be large goes in on stdin: one argv string on Linux ends at 128 KB.
mk_payload() {
  printf '%s' "$1" | jq -Rs --arg cwd "$2" \
    '{tool_name: "Bash", tool_input: {command: .}, cwd: $cwd, hook_event_name: "PreToolUse"}'
}
mk_file_payload() {
  jq -n --arg fp "$1" --arg cwd "$2" \
    '{tool_name: "Edit", tool_input: {file_path: $fp}, cwd: $cwd, hook_event_name: "PreToolUse"}'
}
mk_mcp_payload() {
  printf '%s' "$1" | jq -c --arg cwd "$2" \
    '{tool_name: "mcp__fs__write_file", tool_input: ., cwd: $cwd, hook_event_name: "PreToolUse"}'
}

pass() { TOTAL=$((TOTAL + 1)); printf '  ok    %s\n' "$1"; }
fail() { TOTAL=$((TOTAL + 1)); FAILED=$((FAILED + 1)); printf '  FAIL  %s\n' "$1"; }
# decided <want> <exit code> <output> -- true when the hook exited 0 and its output is
# a deny (want "deny") or empty (want "allow"). Sets `decision`.
decided() {
  decision=$(printf '%s' "$3" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)
  [[ "$2" -eq 0 ]] || return 1
  if [[ "$1" == deny ]]; then [[ "$decision" == deny ]]; else [[ -z "$3" ]]; fi
}

# timed <label> <want> <payload>
timed() {
  local label="$1" want="$2" payload="$3" start end ms out code decision=""
  start=$(now_ms)
  # A hook that blocks forever is killed past the timeout with its whole process
  # group: killing bash alone leaves a child (a sleep) holding the pipe open.
  out=$(printf '%s' "$payload" 2>/dev/null | perl -e '
    my $t = shift; my $p = fork; die "fork: $!" unless defined $p;
    if (!$p) { setpgrp(0, 0); exec @ARGV or die "exec: $!" }
    $SIG{ALRM} = sub { kill "KILL", -$p; waitpid $p, 0; exit 142 };
    alarm $t; waitpid $p, 0; exit($? & 127 ? 128 + ($? & 127) : $? >> 8);
  ' $((_timeout_s + 2)) bash "$HOOK")
  code=$?
  end=$(now_ms)
  ms=$((end - start))
  if [[ "$ms" -ge "$LIMIT_MS" ]]; then
    fail "$label -- took $ms ms of wall time, limit $LIMIT_MS ms (the $_timeout_s s hook timeout less $MARGIN_MS ms)"
  elif ! decided "$want" "$code" "$out"; then
    fail "$label -- decided in $ms ms but wrongly: code=$code decision=[$decision]"
  else
    pass "$label in $ms ms (limit $LIMIT_MS)"
  fi
}

# exec_counted <label> <min> <max> <want> <payload>: the process starts of the guard on
# this payload, counted by PATH shims for the tools it runs. Wall time cannot show
# them: under an endpoint security agent that scans every exec, each costs tens of
# milliseconds (#460). The limits sit a little above today's counts. <min> is there so
# that a hook that exits early cannot pass on a low count.
SHIM_DIR="$TMP_ROOT/shims"; mkdir -p "$SHIM_DIR"
for _tool in git jq sed tr cat cmp head readlink dirname basename grep awk find uname; do
  _real=$(command -v "$_tool") || continue
  printf '#!/bin/sh\necho %s >> "$EXEC_LOG"\nexec %s "$@"\n' "$_tool" "$_real" >"$SHIM_DIR/$_tool"
  chmod +x "$SHIM_DIR/$_tool"
done
exec_counted() {
  local label="$1" min="$2" max="$3" want="$4" payload="$5" n out code decision=""
  EXEC_LOG="$TMP_ROOT/exec.log"; : >"$EXEC_LOG"; export EXEC_LOG
  out=$(printf '%s' "$payload" | PATH="$SHIM_DIR:$PATH" bash "$HOOK" 2>/dev/null)
  code=$?
  n=$(wc -l <"$EXEC_LOG" | tr -d ' ')
  if ! decided "$want" "$code" "$out"; then
    fail "$label -- wanted $want, got code=$code decision=[$decision] out=[${out:0:120}]"
  elif [[ "$n" -gt "$max" ]]; then
    fail "$label -- started $n processes, limit $max"
  elif [[ "$n" -lt "$min" ]]; then
    fail "$label -- started only $n processes, at least $min expected: the hook did not run the path this row is for"
  else
    pass "$label started $n processes (limit $max), $want"
  fi
}

# A guard grown twice as slow still ends inside the limit on a fast machine, so a case
# can also be held to a reference: a fixed amount of the guard's kinds of work (processes,
# jq and sed over the payload, bash matching and splitting a long command), run on this
# machine beside it. CPU time and the least of several runs, so load counts for little.
# Retune the rounds, not REL_PCT, if the guard's share of each kind changes much.
REL_PCT=150
cat >"$TMP_ROOT/reference.sh" <<'EOF'
set -f
payload=$(cat)
for ((i = 0; i < 4; i++)); do
  cmd=$(printf '%s' "$payload" | jq -r .tool_input.command)
  printf '%s\n' "$cmd" | LC_ALL=C tr ';' '\n' | LC_ALL=C sed -E 's/(^| )x+/ /g' >/dev/null
  git -C "$1" rev-parse HEAD >/dev/null
done
for ((i = 0; i < 8; i++)); do
  case "$cmd" in *zz*|*[hH][oO][oO][kK]*) ;; esac
  words=($cmd)
done
EOF
# cpu_least <var> <payload file> <script> [arg]: lowers <var> to the user and system CPU
# of one run and all it waits for, in ms.
cpu_least() {
  local t u s TIMEFORMAT='%3U %3S'
  t=$({ time bash "$3" "${4:-}" <"$2" >/dev/null 2>&1; } 2>&1)
  u="${t% *}"; s="${t#* }"
  t=$((10#${u//[.,]/} + 10#${s//[.,]/}))
  [[ "$t" -ge "${!1}" ]] || printf -v "$1" '%s' "$t"
}
# proportion <label> <repo> <payload>: on bash 3.2 alone, the bash whose slowness with
# long texts this is about and the one the reference was sized on.
proportion() {
  local label="$1: CPU time beside the reference's" i guard=999999 ref=999999
  # shellcheck disable=SC2016 # the hook's bash expands it, not this one
  if [[ "$(bash -c 'echo "${BASH_VERSINFO[0]}"')" != 3 ]]; then
    printf '  skip  %s -- not bash 3.2; CI runs it in the macOS job\n' "$label"
    return 0
  fi
  # One locale for both sides, whatever the caller's: bash's own speed turns on it.
  local LC_ALL=en_US.UTF-8
  export LC_ALL
  printf '%s' "$3" >"$TMP_ROOT/proportion.json"
  for ((i = 0; i < 5; i++)); do
    cpu_least guard "$TMP_ROOT/proportion.json" "$HOOK"
    cpu_least ref "$TMP_ROOT/proportion.json" "$TMP_ROOT/reference.sh" "$2"
  done
  if [[ $((guard * 100)) -le $((ref * REL_PCT)) ]]; then
    pass "$label: $guard ms to $ref ms (limit $REL_PCT%)"
  else
    fail "$label: $guard ms to $ref ms, over $REL_PCT%: the guard has grown slower for this input"
  fi
}

echo "=== guard wall-clock: decides inside ${_timeout_s} s less ${MARGIN_MS} ms (serial, never beside another suite) ==="

ex="$TMP_ROOT/execs"; new_repo "$ex" feat/ex "$ex/.githooks"
exec_counted "an Edit of an ordinary file: process starts" 1 3 allow "$(mk_file_payload "$ex/README.md" "$ex")"
exec_counted "an MCP write of an ordinary file: process starts" 1 3 allow "$(mk_mcp_payload '{"path":"README.md"}' "$ex")"
exec_counted "git status on a feature branch, floor armed: process starts" 5 14 allow \
  "$(mk_payload "git status" "$ex")"
exec_counted "git -C <cwd> worktree remove: process starts" 5 14 allow \
  "$(mk_payload "git -C $ex worktree remove $TMP_ROOT/nosuch" "$ex")"
exec_counted "git commit on a feature branch, floor armed: process starts" 15 30 allow \
  "$(mk_payload "git commit -m x" "$ex")"
git -C "$ex" checkout -q master
exec_counted "git commit on master, floor armed, git's to refuse: process starts" 15 30 allow \
  "$(mk_payload "git commit -m x" "$ex")"
git -C "$ex" config core.hooksPath .husky
exec_counted "git commit on master, floor not armed: process starts" 6 18 deny \
  "$(mk_payload "git commit -m x" "$ex")"

# Another tool's hooks keep this one unarmed, so the strict reader runs too.
sc="$TMP_ROOT/split"; new_repo "$sc" feat/sc .husky

_g="gi""t"; _hp="hooks""Path"
heredoc_cmd() {
  local i body=''
  for ((i = 0; i < $1; i++)); do
    body+="const r$i = files.filter((f) => f.endsWith('.md') && !seen.has(f)).map((f) => ({ f, n: $i }));"$'\n'
  done
  printf '%s' "S=/tmp/probe-x; rm -rf \$S; mkdir -p \$S/a \$S/b; cd $sc && $_g archive HEAD docs | tar -x -C \$S/a; $_g -C $sc archive HEAD docs | tar -x -C \$S/b; cat > \$S/cmp.mjs <<'EOF'"$'\n'"${body}EOF"$'\n'"node \$S/cmp.mjs \$S/a \$S/b$2"
}

timed "200-line heredoc ahead of a hooks-path write (many clauses)" deny \
  "$(mk_payload "$(heredoc_cmd 200 "; $_g config core.$_hp /dev/null")" "$sc")"
_blob=$(head -c 72000 /dev/zero | tr '\0' 'Q' | sed 's/\(.\{70\}\)/\1 /g')
timed "72 KB one-line clause ahead of a hooks-path write" deny \
  "$(mk_payload "echo $_blob > /dev/null; $_g config core.$_hp /dev/null" "$sc")"

# A long line ahead of a commit, so every scan and the strict reader walk it.
_again="echo \"#1\"; $_g -C \"\" status; bash -c 'ls'; "
git -C "$sc" checkout -q master
timed "72 KB one-line clause, then a commit on master" deny \
  "$(mk_payload "${_again}echo $_blob; $_g com""mit -m x" "$sc")"
timed "5000 short words, then a commit on master" deny \
  "$(mk_payload "${_again}$_g log $(printf '%05000d' 0 | sed 's/0/ab /g'); $_g com""mit -m x" "$sc")"
# One 200 KB clause, once quadratic in its length (#467).
_w=$(printf '%010000d' 0 | tr 0 Q); _words=''
for ((i = 0; i < 20; i++)); do _words+=" $_w"; done
_long=$(mk_payload "$_g status$_words; $_g com""mit -m x" "$sc")
timed "200 KB clause, then a commit on master" deny "$_long"
proportion "200 KB clause" "$sc" "$_long"
# Backslashes, whose reading was quadratic too, and a skipped hook spelled with one.
_esc=$(printf '%040000d' 0 | tr 0 Q | sed 's/\(.\{70\}\)/\1 \\"/g')
timed "40 KB clause with an escaped quote every 70 bytes" deny \
  "$(mk_payload "$_g status $_esc $_g com""mit --no-\\verify" "$sc")"
_glued=''
for ((i = 0; i < 3000; i++)); do _glued+=" refs/x:feat/w$i>l"; done
timed "3000 redirected words, then a commit on master" deny \
  "$(mk_payload "$_g add$_glued; $_g com""mit -m x" "$sc")"
git -C "$sc" checkout -q feat/sc
# A comment that ends in a backslash, behind a heredoc (#961), with a `cd` in a
# subshell in front (#963).
_script=$(for ((i = 0; i < 100; i++)); do printf '%s\n' "x$i=(\$(basename \"\$f\" .md)) # step $i, it's \$(date)"; done)
timed "100-line heredoc the shell expands, then a replace ref" deny \
  "$(mk_payload "(cd docs && ls); cat > f <<EOF"$'\n'"$_script"$'\nEOF\n# then \\\n'"$_g replace a b" "$sc")"

# An ordinary file written by heredoc, with a `cd` in a subshell behind it. It is
# allowed, so every scan runs, and one that walked every clause every time took 5
# to 8 s (#961, #963).
_file=$(for ((i = 0; i < 40; i++)); do
  printf '%s\n' "// step $i: \`readAll\` keeps what the run left; it's read once, and a stash counts for nothing (see #$i)" \
    "import { readFile$i, writeFile$i } from 'node:fs/promises';" \
    "const rows$i = files.filter((f) => f.endsWith('.md') && !seen.has(f)).map((f) => ({ f, n: $i }));" \
    "if (!rows$i.length || rows$i.some((r) => r.n < $i)) { console.error(\`none of \${rows$i.length} | \${dir}\`); process.exit(1); }" \
    "  let out$i = '' ; for (const [k, v] of Object.entries(env)) out$i += v > \"a b\" ? '' : \`\${k}, \${v}; \`; // \"a b\" & 'c d'" \
    "test('case $i: a \"quoted\" name; and a pipe | in it', async () => {" \
    "  assert.match(await run(\`cd \${dir} && ls\`), /^ok $i\\n\$/m); await rm(dir, { recursive: true });" \
    "  const log$i = execFileSync('git', ['log', '-1', '--format=%s'], { cwd: dir }).toString(); // one; two" \
    "});" "| column $i | \`npm test\` & \`npm run lint\` | done; see the notes (part $i) |"
done)
for _q in "'EOF'" EOF; do
  timed "400-line file by heredoc (<<$_q), then a cd in a subshell" allow \
    "$(mk_payload "mkdir -p out && cat > out/x <<$_q"$'\n'"$_file"$'\nEOF\n(cd out && ls -l)\n' "$sc")"
done

_many=$(for ((i = 0; i < 8000; i++)); do printf '%s\n' "pkg$i/x/x/.gitkeep"; done | jq -R . | jq -s '{paths: (. + ["zzz/.git/config"])}')
timed "8000 MCP strings, a .git path last" deny "$(mk_mcp_payload "$_many" "$sc")"

echo
if [[ "$FAILED" -gt 0 ]]; then
  echo "wall-clock: $FAILED of $TOTAL case(s) failed."
  exit 1
fi
echo "wall-clock: $TOTAL / $TOTAL decided inside the limit."
