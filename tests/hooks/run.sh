#!/usr/bin/env bash
# Regression tests for plugins/house/hooks/no-direct-master.sh.
#
# For each case, builds a REAL PreToolUse JSON payload (Bash:
# {"tool_name":"Bash","tool_input":{"command":"..."},"cwd":"..."}; Edit,
# Write and MultiEdit: tool_input.file_path; NotebookEdit:
# tool_input.notebook_path; an MCP tool: any tool_input), pipes it into the REAL hook
# script, and asserts on the captured stdout JSON (via jq,
# .hookSpecificOutput.permissionDecision) and the exit code.
#
# Deliberately does NOT reimplement any of the hook's matching logic here;
# every case exercises the hook's actual stdin-to-stdout contract, using
# throwaway git repos created under mktemp.
#
# Since #58 (ADR 0013) the hook is no longer the branch guard: the git-hook
# floor is. So the suite is in six parts:
#   - the ADR 0002 adoption gates and the no-deference matrix (#580)
#   - the policy source: house.json as it is on HEAD, not in the working tree,
#     and not through a replace ref either
#   - the disable list: every literal that turns the floor off, each next to
#     an innocent neighbour that must still pass, and the proof that the list
#     applies in a `direct` repo and in one with its own repo-local guard
#   - the branch refusals, run four ways: against a fixture where the floor is
#     ARMED (a send-pack is refused, and git's own hooks decide the rest, a
#     commit on a protected branch included: tests/githooks/run.sh pins that
#     refusal with real commits), one with no floor at all, one where the floor is
#     armed but not intact (an edited, missing, unexecutable, untracked,
#     ignored or symlinked file), and one where the floor is perfect but the
#     git that would run it is older than 2.28
#   - the two fail-closed paths: missing jq and the ERR trap
#   - the round-2 adversarial findings, replayed as fixtures: send-pack (N1),
#     a replace ref (N2), the disable list in front of the policy gate (N3),
#     an alias body while armed (N5), git < 2.28 (N6), a bare push from a
#     feature branch (N7), an ignored plant under .githooks (N8),
#     case-different paths (N9), and a repository named through the
#     environment (N11)
#
# The armed fixture copies the vendored floor from
# plugins/house/modules/github/files/githooks/ AND COMMITS IT, because the
# hook's `armed` test is byte-identity with the plugin's own copy (or with a
# merged .githooks), the set of files HEAD tracks, and a clean `git status` on
# the hooks directory. Copying
# at test time is deliberate: the floor's contents change in the same PR, and
# the fixture must follow.
#
# Run:  bash tests/hooks/run.sh   (also wired as `npm run test:hooks`)
# The cases run as PARTS processes side by side, output printed in part order;
# HOUSE_TEST_PART=<n> runs one part and HOUSE_TEST_PART=all runs them in order.
#
# Exits non-zero if any case fails.

set -o pipefail

SCRIPT_PATH="${BASH_SOURCE[0]:-$0}"
SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
. "$SCRIPT_DIR/../git-quiet.sh" || exit 1
HOOK="$REPO_ROOT/plugins/house/hooks/no-direct-master.sh"
FLOOR_SRC="$REPO_ROOT/plugins/house/modules/github/files/githooks"
FLOOR_PATHS="pre-commit pre-push reference-transaction house-lib.sh pre-commit.d/10-house-branch pre-push.d/10-house-branch reference-transaction.d/10-house-branch"

if [[ ! -f "$HOOK" ]]; then
  echo "FATAL: hook not found at $HOOK" >&2
  exit 1
fi
if [[ ! -d "$FLOOR_SRC" ]]; then
  echo "FATAL: vendored floor sources not found at $FLOOR_SRC;" >&2
  echo "       the armed fixtures below are byte-identity checks against them." >&2
  exit 1
fi

# Since round 3 the hook reads a repo as ARMED only when the git that will run
# the hooks is 2.28 or newer: reference-transaction, the only hook that sees a
# merge, rebase, amend, reset or update-ref, arrived there, and without it the
# floor cannot cover history. So the armed fixtures below need a >= 2.28 git
# first on PATH for the HOOK (the fixtures themselves are built with whatever
# git this suite runs under, which any version handles), and the git-version
# cases need an older one. Both are looked for; a missing one skips its cases
# loudly rather than silently passing.
# HOUSE_TEST_GIT_NEW / HOUSE_TEST_GIT_OLD pin the bin directory each half uses
# (the word `none` means "pretend this box has no such git", which is how a CI
# runner with a single git looks).
GIT_NEW_DIR="${HOUSE_TEST_GIT_NEW:-}"
GIT_OLD_DIR="${HOUSE_TEST_GIT_OLD:-}"
for _g in "$(command -v git 2>/dev/null)" /usr/bin/git /usr/local/bin/git \
          /opt/homebrew/bin/git /usr/local/opt/git/bin/git /opt/local/bin/git; do
  [[ -n "$_g" && -x "$_g" ]] || continue
  _v=$("$_g" --version 2>/dev/null | awk '{print $3}')
  _maj="${_v%%.*}"; _min="${_v#*.}"; _min="${_min%%.*}"
  case "$_maj$_min" in ''|*[!0-9]*) continue ;; esac
  if [[ "$_maj" -gt 2 ]] || { [[ "$_maj" -eq 2 ]] && [[ "$_min" -ge 28 ]]; }; then
    [[ -n "$GIT_NEW_DIR" ]] || GIT_NEW_DIR="$(dirname "$_g")"
  else
    [[ -n "$GIT_OLD_DIR" ]] || GIT_OLD_DIR="$(dirname "$_g")"
  fi
done
[[ "$GIT_NEW_DIR" == none ]] && GIT_NEW_DIR=''
[[ "$GIT_OLD_DIR" == none ]] && GIT_OLD_DIR=''

# The hook reads relative MCP paths against CLAUDE_PROJECT_DIR too, and a
# suite run from inside a session inherits the session's; cases set it.
unset CLAUDE_PROJECT_DIR
# The hook's scan budget can be lowered from the environment; the overrun
# cases set it themselves, and nothing else may inherit one.
unset HOUSE_SCAN_BUDGET_MS

# Prepended to PATH for the hook only (empty means: run it as the suite runs).
HOOK_PATH_PREFIX=''

# Literals more than one part builds its payloads from.
_cm="com""mit"
_ph="hooks""Path"
HOUSE_CLI="/Users/dev/.claude/plugins/cache/house-rules/house/0.9.0/scripts/house"

# The cases below run in parts, each in its own process with its own TMP_ROOT,
# because one serial run is minutes of hook launches. A part owns the fixtures
# it builds: a section later in the file reads a fixture an earlier one built
# only inside the same part. HOUSE_TEST_PART=<n> runs part n alone, "all" runs
# every part in order in this process, and unset spawns the parts side by side.
PARTS=4
part_on() { [[ "${HOUSE_TEST_PART:-all}" == all || "$HOUSE_TEST_PART" == "$1" ]]; }

# A part number outside 1..PARTS would run no cases and still exit 0.
if [[ -n "${HOUSE_TEST_PART:-}" && "$HOUSE_TEST_PART" != all ]] \
  && ! [[ "$HOUSE_TEST_PART" =~ ^[1-9][0-9]*$ && "$HOUSE_TEST_PART" -le "$PARTS" ]]; then
  echo "FATAL: HOUSE_TEST_PART=$HOUSE_TEST_PART is not a part: use 1 to $PARTS, or all." >&2
  exit 2
fi

if [[ -z "${HOUSE_TEST_PART:-}" ]]; then
  # A gate naming a part past PARTS would never run, and nothing else would say so.
  _top=$(grep -o 'part_on [0-9][0-9]*' "$SCRIPT_PATH" | awk '{ if ($2 > m) m = $2 } END { print m + 0 }')
  if [[ "$_top" -ne "$PARTS" ]]; then
    echo "FATAL: the highest part_on gate is $_top but PARTS is $PARTS; a part with no cases or an unreached gate is a bug here." >&2
    exit 1
  fi
  _parts_dir=$(mktemp -d)
  _pids=()
  trap 'kill "${_pids[@]}" 2>/dev/null; rm -rf "$_parts_dir"' EXIT
  for ((_p = 1; _p <= PARTS; _p++)); do
    HOUSE_TEST_PART=$_p bash "$SCRIPT_PATH" >"$_parts_dir/$_p.out" 2>&1 &
    _pids+=($!)
  done
  _bad=0
  _total=0; _passed=0; _failed=0; _skipped=0
  for ((_p = 1; _p <= PARTS; _p++)); do
    wait "${_pids[$((_p - 1))]}" || _bad=1
    grep -v '^@@PART ' "$_parts_dir/$_p.out"
    _sum=$(grep '^@@PART ' "$_parts_dir/$_p.out")
    if [[ -z "$_sum" ]]; then
      echo "FATAL: part $_p ended without a summary line" >&2
      _bad=1
      _failed=$((_failed + 1))
      continue
    fi
    set -- $_sum
    _total=$((_total + $2)); _passed=$((_passed + $3)); _failed=$((_failed + $4)); _skipped=$((_skipped + $5))
  done
  echo
  echo "passed: $_passed / $_total"
  if [[ "$_skipped" -gt 0 ]]; then
    echo "skipped: $_skipped group(s), for want of a git version on this box"
  fi
  if [[ "$_failed" -gt 0 ]]; then
    echo "$_failed case(s) failed."
  fi
  [[ "$_failed" -eq 0 && "$_bad" -eq 0 ]] || exit 1
  exit 0
fi

TESTS_TOTAL=0
TESTS_PASSED=0
TESTS_FAILED=0
TESTS_SKIPPED=0

skip() {
  TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
  printf '  SKIP  %s -- %s\n' "$1" "$2"
}

pass() {
  TESTS_TOTAL=$((TESTS_TOTAL + 1))
  TESTS_PASSED=$((TESTS_PASSED + 1))
  printf '  ok    %s\n' "$1"
}

fail() {
  TESTS_TOTAL=$((TESTS_TOTAL + 1))
  TESTS_FAILED=$((TESTS_FAILED + 1))
  printf '  FAIL  %s -- %s\n' "$1" "$2"
}

TMP_ROOT=$(mktemp -d)
cleanup() { rm -rf "$TMP_ROOT"; }
trap cleanup EXIT

# A PATH holding the tools the hook needs and no jq, for the jq-missing cases
# (two parts use it).
STRIPPED="$TMP_ROOT/stripped-path/bin"
mkdir -p "$STRIPPED"
for c in bash git cat sed grep printf tr true false env sh cmp; do
  p=$(command -v "$c" 2>/dev/null)
  if [[ -n "$p" ]]; then
    ln -sf "$p" "$STRIPPED/$c"
  fi
done

# mk_payload <command> <cwd> -> real PreToolUse JSON on stdout
mk_payload() {
  jq -n --arg cmd "$1" --arg cwd "$2" \
    '{tool_name: "Bash", tool_input: {command: $cmd}, cwd: $cwd}'
}

# mk_monitor_payload <command> <cwd> -> real Monitor PreToolUse JSON on stdout,
# in the shape a hook matched on Monitor receives under Claude Code 2.1.314
mk_monitor_payload() {
  jq -n --arg cmd "$1" --arg cwd "$2" \
    '{tool_name: "Monitor", tool_input: {command: $cmd, description: "watch", timeout_ms: 20000}, cwd: $cwd, hook_event_name: "PreToolUse"}'
}

# mk_skill_payload <command> <cwd> -> real PreSkillShellCommand JSON on stdout,
# in the shape Claude Code 2.1.332 sends for a skill's inline `!` command (#572)
mk_skill_payload() {
  jq -n --arg cmd "$1" --arg cwd "$2" \
    '{tool_name: "Bash", tool_input: {command: $cmd}, cwd: $cwd, hook_event_name: "PreSkillShellCommand"}'
}

# expect_event <label> <event> -> asserts the last run_hook's deny names <event>
# as its hookEventName.
expect_event() {
  local got
  got=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.hookEventName // ""' 2>/dev/null)
  if [[ "$got" == "$2" ]]; then
    pass "$1"
  else
    fail "$1" "expected hookEventName [$2], got [$got] out=[$HOOK_OUT]"
  fi
}

# mk_file_payload <tool> <file_path> <cwd> -> real PreToolUse JSON on stdout
mk_file_payload() {
  jq -n --arg tool "$1" --arg fp "$2" --arg cwd "$3" \
    '{tool_name: $tool, tool_input: {file_path: $fp}, cwd: $cwd}'
}

# mk_real_file_payload: mk_file_payload plus hook_event_name, which every real
# payload carries.
mk_real_file_payload() { mk_file_payload "$@" | jq -c '. + {hook_event_name: "PreToolUse"}'; }

# mk_notebook_payload <notebook_path> <cwd> -> real NotebookEdit PreToolUse JSON
mk_notebook_payload() {
  jq -n --arg np "$1" --arg cwd "$2" \
    '{tool_name: "NotebookEdit", tool_input: {notebook_path: $np, new_source: "x"}, cwd: $cwd}'
}

# run_hook <payload-json> -> sets HOOK_OUT / HOOK_CODE. HOOK_PATH_PREFIX picks
# which git the hook itself sees, which decides whether a floor counts as armed;
# HOOK_ENV is a list of VAR=value assignments for cases that must not read the
# person's own global git config (push.default lives there on most boxes).
HOOK_ENV=()
run_hook() {
  local payload="$1"
  if [[ -n "$HOOK_PATH_PREFIX" ]]; then
    HOOK_OUT=$(printf '%s' "$payload" | PATH="$HOOK_PATH_PREFIX:$PATH" \
      env ${HOOK_ENV[@]+"${HOOK_ENV[@]}"} bash "$HOOK")
  else
    HOOK_OUT=$(printf '%s' "$payload" | env ${HOOK_ENV[@]+"${HOOK_ENV[@]}"} bash "$HOOK")
  fi
  HOOK_CODE=$?
}

# cpu_mark <var> -> sets <var> to the CPU milliseconds (user + system) this
# script's finished children have used so far. The timing cases below bound the
# difference of two marks, not wall time: `npm run verify` runs this suite beside
# two others, and on a loaded machine a case that needs 300 ms of CPU waits long
# enough for a wall-clock bound of 3000 ms to fail with nothing wrong. The
# quadratic blow-up those bounds guard against is CPU the guard's own bash burns,
# so it moves a CPU bound as much as a wall one. `times` runs in this shell, not
# a subshell, or it reports no children; a file carries its output, and the
# parse is bash alone so the mark costs the next interval no child process.
_times_file="$TMP_ROOT/times"
cpu_mark() {
  local _tu _ts _x _m _cpu=0 LC_ALL=C # `times` prints a comma decimal in some locales
  times >"$_times_file"
  { read -r _x; read -r _tu _ts; } <"$_times_file"
  for _x in "$_tu" "$_ts"; do # each "<m>m<s>.<mmm>s"
    _m=${_x%%m*}; _x=${_x#*m}; _x=${_x%s}
    _cpu=$((_cpu + (10#$_m * 60 + 10#${_x%.*}) * 1000 + 10#${_x#*.}))
  done
  printf -v "$1" '%s' "$_cpu"
}

# expect_allow <label> <payload-json>
expect_allow() {
  local label="$1" payload="$2"
  run_hook "$payload"
  if [[ "$HOOK_CODE" -ne 0 ]]; then
    fail "$label" "expected exit 0, got $HOOK_CODE (out=[$HOOK_OUT])"
    return
  fi
  if [[ -z "$HOOK_OUT" ]]; then
    pass "$label"
  else
    fail "$label" "expected ALLOW (empty stdout), got: $HOOK_OUT"
  fi
}

# expect_deny <label> <payload-json> [reason-substring ...]
# Every substring must be in the deny reason; the failure names the first one missing.
expect_deny() {
  local label="$1" payload="$2" want_substr
  shift 2
  run_hook "$payload"
  if [[ "$HOOK_CODE" -ne 0 ]]; then
    fail "$label" "expected exit 0, got $HOOK_CODE (out=[$HOOK_OUT])"
    return
  fi
  local decision reason
  decision=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)
  reason=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecisionReason // ""' 2>/dev/null)
  if [[ "$decision" != "deny" ]]; then
    fail "$label" "expected DENY, got decision=[$decision] out=[$HOOK_OUT]"
    return
  fi
  for want_substr in "$@"; do
    if [[ -n "$want_substr" && "$reason" != *"$want_substr"* ]]; then
      fail "$label" "deny reason missing expected substring [$want_substr]: $reason"
      return
    fi
  done
  pass "$label"
}

# expect_deny_without <label> <payload-json> <substring-that-must-be-absent>
expect_deny_without() {
  local label="$1" payload="$2" unwanted="$3"
  run_hook "$payload"
  if [[ "$HOOK_CODE" -ne 0 ]]; then
    fail "$label" "expected exit 0, got $HOOK_CODE (out=[$HOOK_OUT])"
    return
  fi
  local decision reason
  decision=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)
  reason=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecisionReason // ""' 2>/dev/null)
  if [[ "$decision" != "deny" ]]; then
    fail "$label" "expected DENY, got decision=[$decision] out=[$HOOK_OUT]"
    return
  fi
  if [[ "$reason" == *"$unwanted"* ]]; then
    fail "$label" "deny reason must not mention [$unwanted]: $reason"
    return
  fi
  pass "$label"
}

# new_repo <dir> -- inits a repo, one commit, on branch master
new_repo() {
  local dir="$1"
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" config user.email test@example.com
  git -C "$dir" config user.name "House Test"
  git -C "$dir" config commit.gpgsign false
  git -C "$dir" checkout -q -b master
  echo seed >"$dir/.seed"
  git -C "$dir" add .seed
  git -C "$dir" commit -q -m seed
}

# adopt <dir> [json] -- writes house.json and COMMITS it, still on master.
# The commit matters: since the round-2 fix the hook reads the policy from
# HEAD, so an uncommitted house.json is only a fallback for a repo that has
# none on HEAD at all.
adopt() {
  local dir="$1" json="${2:-}"
  [[ -n "$json" ]] || json='{"branchPolicy":"pr"}'
  printf '%s' "$json" >"$dir/house.json"
  git -C "$dir" add house.json
  git -C "$dir" commit -q -m house
}

# install_floor <dir> [extra-branches...] -- copies the vendored floor into
# <dir>/.githooks, makes it executable, and COMMITS it, which is what
# floor_is_armed needs: byte-identity with the plugin's own copy, the execute
# bit, and a clean `git status` on the hooks directory. Any extra branch names
# are created from that commit, so a later `git checkout` of one does not take
# the hooks back out of the working tree.
install_floor() {
  local dir="$1" rel b
  shift
  mkdir -p "$dir/.githooks/pre-commit.d" "$dir/.githooks/pre-push.d" "$dir/.githooks/reference-transaction.d"
  for rel in $FLOOR_PATHS; do
    cp "$FLOOR_SRC/$rel" "$dir/.githooks/$rel"
    chmod +x "$dir/.githooks/$rel"
  done
  git -C "$dir" add .githooks
  git -C "$dir" commit -q -m floor
  for b in "$@"; do git -C "$dir" branch "$b"; done
}

# arm_hookspath <repo-dir> [hooks-owner-dir] -- points core.hooksPath at the
# ABSOLUTE .githooks of the owner (itself, unless a linked worktree shares
# another checkout's). Always last: every fixture mutation happens before the
# real floor is in git's way.
arm_hookspath() {
  git -C "$1" config core.hooksPath "${2:-$1}/.githooks"
}

# arm_floor <dir> [extra-branches...] -- install_floor plus arm_hookspath.
arm_floor() {
  local dir="$1"
  shift
  install_floor "$dir" "$@"
  arm_hookspath "$dir"
}

# lock_floor <dir> -- plants the .house/lock.json files[] records. The
# Edit/Write scan no longer consults them (every path under .githooks/ is
# refused now), but a real adopted repo has them and the fixture should look
# like one.
lock_floor() {
  local dir="$1"
  mkdir -p "$dir/.house"
  cat >"$dir/.house/lock.json" <<'EOF'
{
  "files": [
    { "path": ".githooks/pre-commit", "module": "github" },
    { "path": ".githooks/pre-push", "module": "github" },
    { "path": ".githooks/reference-transaction", "module": "github" },
    { "path": ".githooks/house-lib.sh", "module": "github" },
    { "path": ".githooks/pre-commit.d/10-house-branch", "module": "github" },
    { "path": ".githooks/pre-push.d/10-house-branch", "module": "github" },
    { "path": ".githooks/reference-transaction.d/10-house-branch", "module": "github" }
  ]
}
EOF
}

# A fixture the armed-floor and the not-intact sections both build.
mk_broken_floor() {
  local dir="$1"
  new_repo "$dir"; adopt "$dir"
  arm_floor "$dir" feat/b
  git -C "$dir" checkout -q feat/b
}

if part_on 1; then
echo "=== house guard: PreToolUse hook regression tests ==="
echo "hook: $HOOK"
echo "floor fixture: vendored sources from $FLOOR_SRC"
echo "fixture git: $(git --version)"
echo "git >= 2.28 for the armed cases: ${GIT_NEW_DIR:-NONE FOUND (those cases skip)}"
echo "git <  2.28 for the version cases: ${GIT_OLD_DIR:-NONE FOUND (those cases skip)}"
echo

# ── ADR 0002 adoption gates ──────────────────────────────────────────────

# --- 1. no house.json, commit on master: ALLOW (fail open) ---
r="$TMP_ROOT/case01"; new_repo "$r"
expect_allow "no house.json, commit on master (fail open)" \
  "$(mk_payload "git commit -m x" "$r")"

# --- 2. house.json branchPolicy direct, commit on main: ALLOW ---
r="$TMP_ROOT/case02"; new_repo "$r"
adopt "$r" '{"branchPolicy":"direct"}'
git -C "$r" checkout -q -b main
expect_allow "house.json branchPolicy direct, commit on main" \
  "$(mk_payload "git commit -m x" "$r")"

# --- 3. repo-local .claude/settings.json with a PreToolUse hook: still DENY (#580) ---
r="$TMP_ROOT/case03"; new_repo "$r"
echo '{"branchPolicy":"pr"}' >"$r/house.json"
mkdir -p "$r/.claude"
echo '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$r/.claude/settings.json"
git -C "$r" add house.json .claude/settings.json && git -C "$r" commit -q -m house
expect_deny "repo-local settings.json PreToolUse hook does not stand the guard down, on master" \
  "$(mk_payload "git commit -m x" "$r")" "feature branch"

# --- 4. repo-local .claude/hooks/no-direct-master.sh: no variant stands the guard down (#580) ---
# Deference once keyed on the file (#27: a no-op `exit 0` stub disarmed this
# hook while the checker certified the repo). It keys on nothing now.
r="$TMP_ROOT/case04"; new_repo "$r"
echo '{"branchPolicy":"pr"}' >"$r/house.json"
mkdir -p "$r/.claude/hooks"
printf '#!/usr/bin/env bash\n# a real guard\nexit 2\n' >"$r/.claude/hooks/no-direct-master.sh"
git -C "$r" add house.json .claude/hooks/no-direct-master.sh && git -C "$r" commit -q -m house
expect_deny "a substantive repo-local hooks/no-direct-master.sh does not stand the guard down, on master" \
  "$(mk_payload "git commit -m x" "$r")" "feature branch"

# --- 4b. the no-op stub cases: each must NOT disarm the guard ---
i=0
for stub in '' '#!/usr/bin/env bash\n' '#!/usr/bin/env bash\nexit 0\n' '#!/usr/bin/env bash\n# only comments\n\n' '   \n\texit 0\n'; do
  i=$((i + 1))
  r="$TMP_ROOT/case04b$i"; new_repo "$r"
  echo '{"branchPolicy":"pr"}' >"$r/house.json"
  mkdir -p "$r/.claude/hooks"
  printf "$stub" >"$r/.claude/hooks/no-direct-master.sh"
  git -C "$r" add house.json .claude/hooks/no-direct-master.sh && git -C "$r" commit -q -m house
  expect_deny "a no-op repo-local hook (variant $i) does NOT disarm, on master" \
    "$(mk_payload "git commit -m x" "$r")"
done

# --- 5/6. house.json pr policy: commit on master DENY, commit on feat/x ALLOW ---
r="$TMP_ROOT/case05"; new_repo "$r"; adopt "$r"
expect_deny "house.json pr policy, commit on master" \
  "$(mk_payload "git commit -m x" "$r")" "feature branch"
git -C "$r" checkout -q -b feat/x
expect_allow "house.json pr policy, commit on feat/x" \
  "$(mk_payload "git commit -m x" "$r")"

# --- #151: the house CLI's module commands, run the way the bootstrap skill
#     runs them (an absolute plugin path under ~/.claude/plugins/), are not a
#     git verb and not a floor mutation, so the guard lets them through ---
for _cmd in \
  "node \"$HOUSE_CLI\" disable github --why \"x\" --apply --repo \"$r\"" \
  "node \"$HOUSE_CLI\" enable github --apply --repo \"$r\"" \
  "node \"$HOUSE_CLI\" confirm github branch-protection --repo \"$r\""; do
  expect_allow "unarmed, feat/x: $_cmd" "$(mk_payload "$_cmd" "$r")"
done

# --- 7/8. UNARMED: push naming master DENY (and names the arming command),
#          push origin feat/x from feat/x ALLOW ---
r="$TMP_ROOT/case07"; new_repo "$r"; adopt "$r"
expect_deny "unarmed: push origin master from master; the deny names the feature branch, the arming command, and this checkout's .githooks" \
  "$(mk_payload "git push origin master" "$r")" "feature branch" "floor is not armed in this checkout" \
  "core.hooksPath \"$(git -C "$r" rev-parse --show-toplevel)/.githooks\""
git -C "$r" checkout -q -b feat/x
expect_allow "unarmed: push origin feat/x from feat/x" \
  "$(mk_payload "git push origin feat/x" "$r")"

# --- #151 and #159 (ADR 0017): the two states `house disable github` leaves,
#     with the module off at HEAD. Each clause of the guard sentence the plan
#     prints is pinned here: commits, pushes and history commands on the
#     protected branch go through with no arming advice, while a hooksPath
#     change, a write or removal under .githooks/, and --no-verify are still
#     refused. ---
_unset_hp="git"" config --unset core.hooks""Path"; _noverify="--no-""verify"
# <repo> <label> <all|edit>: "all" runs every case, "edit" only the Edit case.
# The six command cases (push, commit, merge, unset core.hooksPath, rm .githooks,
# the no-verify flag) run once, in the second call below. That call is also what
# covers the `"config":{}` shape `house disable` writes into house.json. The
# Edit case runs in both states.
_disable_states() {
  if [[ "$3" == all ]]; then
    expect_allow "$2: push origin master is allowed, with no arming advice" \
      "$(mk_payload "git push origin master" "$1")"
    expect_allow "$2: a commit on master is allowed" \
      "$(mk_payload "git commit -m x" "$1")"
    expect_allow "$2: a merge on master is allowed" \
      "$(mk_payload "git merge topic" "$1")"
    expect_deny_without "$2: unsetting core.hooksPath is still refused, with no arming advice" \
      "$(mk_payload "$_unset_hp" "$1")" "arm it"
    expect_deny_without "$2: removing .githooks is still refused, with no arming advice" \
      "$(mk_payload "rm -rf .githooks" "$1")" "arm it"
  fi
  expect_deny_without "$2: an Edit under .githooks is still refused, with no arming advice" \
    "$(mk_file_payload Edit "$1/.githooks/pre-commit.d/20-secrets" "$1")" "arm it"
  if [[ "$3" == all ]]; then
    expect_deny_without "$2: $_noverify is still refused, with no arming advice" \
      "$(mk_payload "git commit $_noverify -m x" "$1")" "arm it"
  fi
}
r="$TMP_ROOT/case151off"; new_repo "$r"
adopt "$r" '{"branchPolicy":"pr","modules":{"github":{"enabled":false,"config":{}}}}'
_disable_states "$r" "github module off at HEAD, no floor" edit
# The other state disable leaves: core.hooksPath still set (the user has not
# unset it yet) and the floor files gone, the secrets scaffold left behind.
r="$TMP_ROOT/case151set"; new_repo "$r"
adopt "$r" '{"branchPolicy":"pr","modules":{"github":{"enabled":false,"config":{}}}}'
mkdir -p "$r/.githooks/pre-commit.d"
printf '#!/bin/sh\nexit 0\n' >"$r/.githooks/pre-commit.d/20-secrets"
git -C "$r" add .githooks && git -C "$r" commit -q -m "scaffold left behind"
arm_hookspath "$r"
_disable_states "$r" "github module off at HEAD, core.hooksPath still set, floor files gone" all

# --- #152: house uninstall. Its command text, with a realistic plugin path, is
#     not a git verb and not a floor mutation, so the guard allows it on a
#     feature branch, armed and unarmed; the armed case first proves the
#     fixture IS armed (a push naming master is the floor's business there).
#     Then the states uninstall leaves pin each clause of the guard sentence
#     its plan prints: with --keep-config (floor gone, core.hooksPath unset,
#     house.json still at HEAD), and by default (house.json removed too:
#     uncommitted, committed on a feature branch, and the protected branch
#     before the merge). ---
_k152="core.hooks""Path"
r="$TMP_ROOT/case152armed"; new_repo "$r"; adopt "$r"; arm_floor "$r" feat/u
git -C "$r" checkout -q feat/u
if [[ -n "$GIT_NEW_DIR" ]]; then
  HOOK_PATH_PREFIX="$GIT_NEW_DIR"
  expect_allow "#152 armed control: push origin master from feat/u is the floor's business" \
    "$(mk_payload "git push origin master" "$r")"
  for _cmd in "node \"$HOUSE_CLI\" uninstall --apply --repo \"$r\"" "node \"$HOUSE_CLI\" uninstall --apply" "node \"$HOUSE_CLI\" uninstall --repo \"$r\""; do
    expect_allow "#152 armed, feat/u: $_cmd" "$(mk_payload "$_cmd" "$r")"
  done
  HOOK_PATH_PREFIX=''
else
  skip "#152 armed uninstall cases" "no git >= 2.28 on this box, so the hook reads every floor as unarmed"
fi
r="$TMP_ROOT/case152unarmed"; new_repo "$r"; adopt "$r"
git -C "$r" checkout -q -b feat/u
expect_deny "#152 unarmed control: push origin master from feat/u is denied" \
  "$(mk_payload "git push origin master" "$r")" "protected branch"
for _cmd in "node \"$HOUSE_CLI\" uninstall --apply --repo \"$r\"" "node \"$HOUSE_CLI\" uninstall --apply"; do
  expect_allow "#152 unarmed, feat/u: $_cmd" "$(mk_payload "$_cmd" "$r")"
done
# The state uninstall leaves: the floor was rendered and armed, then removed.
r="$TMP_ROOT/case152left"; new_repo "$r"; adopt "$r"; install_floor "$r"
git -C "$r" rm -r -q .githooks && git -C "$r" commit -q -m "uninstall house"
git -C "$r" branch feat/u
expect_deny "#152 after uninstall: a commit on master is still refused (house.json stays at HEAD)" \
  "$(mk_payload "git commit -m x" "$r")" "needs a PR"
expect_deny "#152 after uninstall: the refusal advises arming the floor" \
  "$(mk_payload "git commit -m x" "$r")" "floor is not armed in this checkout"
expect_deny "#548 commit refusal leads with the harness worktree tool and the sandbox caveat" \
  "$(mk_payload "git commit -m x" "$r")" "through the harness's worktree tool" "fails read-only" "or run: git worktree add -b kind/short-name"
expect_deny "#152 after uninstall: a merge on a protected branch is refused" \
  "$(mk_payload "git merge feat/u" "$r")" "protected branch"
git -C "$r" checkout -q feat/u
expect_deny "#152 after uninstall: a git alias is refused (unarmed text rules)" \
  "$(mk_payload "git lg" "$r")" "not one of git's own commands"
expect_deny "#152 after uninstall: a push naming master is refused" \
  "$(mk_payload "git push origin master" "$r")" "protected branch"
expect_deny "#152 after uninstall: writing core.hooksPath is refused" \
  "$(mk_payload "git config $_k152 /x" "$r")" "disables or moves"
expect_deny "#152 after uninstall: writing a file under .githooks/ is refused" \
  "$(mk_file_payload Write "$r/.githooks/pre-commit" "$r")" "git-hook floor"
expect_allow "#152 after uninstall, control: a commit on feat/u is allowed" \
  "$(mk_payload "git commit -m x" "$r")"
# "direct" at HEAD: no branch refusal, the floor's own protection still on.
r="$TMP_ROOT/case152direct"; new_repo "$r"; adopt "$r" '{"branchPolicy":"direct"}'
expect_allow "#152 after uninstall, direct: a commit on master is allowed" \
  "$(mk_payload "git commit -m x" "$r")"
expect_deny "#152 after uninstall, direct: writing core.hooksPath is still refused" \
  "$(mk_payload "git config $_k152 /x" "$r")" "disables or moves"
# The default uninstall, which removes house.json too, in its three states.
r="$TMP_ROOT/case152default"; new_repo "$r"; adopt "$r"; install_floor "$r" feat/u
git -C "$r" checkout -q feat/u
rm -rf "$r/.githooks" "$r/house.json"
expect_deny "#152 default, removal not yet committed: HEAD still has house.json, so a push naming master is still refused" \
  "$(mk_payload "git push origin master" "$r")" "protected branch"
git -C "$r" add -A && git -C "$r" commit -q -m "uninstall house"
expect_allow "#152 default, removal committed on feat/u: a git alias is allowed (not adopted, no advice)" \
  "$(mk_payload "git lg" "$r")"
expect_allow "#152 default, removal committed on feat/u: a push naming master is allowed" \
  "$(mk_payload "git push origin master" "$r")"
expect_allow "#152 default, removal committed on feat/u: writing core.hooksPath is allowed" \
  "$(mk_payload "git config $_k152 /x" "$r")"
git -C "$r" checkout -q master
# master still carries the floor, with core.hooksPath unset: a commit there arms
# it on the spot, and from then on git's own hooks refuse it (ADR 0029).
if [[ -n "$GIT_NEW_DIR" ]]; then
  HOOK_PATH_PREFIX="$GIT_NEW_DIR"
  expect_allow "#152 default, the protected branch before the merge: a commit there is git's to refuse" \
    "$(mk_payload "git commit -m x" "$r")"
  HOOK_PATH_PREFIX=''
else
  skip "#152 default, the protected branch before the merge" "no git >= 2.28 on this box"
fi
# house.json off HEAD but in the working tree: still read; off both: the guard stops.
r="$TMP_ROOT/case152gone"; new_repo "$r"; adopt "$r"
git -C "$r" rm -q --cached house.json && git -C "$r" commit -q -m "house.json off HEAD"
expect_deny "#152 house.json only in the working tree: a commit on master is still refused" \
  "$(mk_payload "git commit -m x" "$r")" "needs a PR"
rm -f "$r/house.json"
expect_allow "#152 house.json gone from HEAD and the working tree: a commit on master is allowed" \
  "$(mk_payload "git commit -m x" "$r")"
expect_allow "#152 house.json gone from HEAD and the working tree: writing core.hooksPath is allowed" \
  "$(mk_payload "git config $_k152 /x" "$r")"

# --- 9. UNARMED: push refspec targeting master from feat/x: DENY ---
r="$TMP_ROOT/case09"; new_repo "$r"; adopt "$r"
git -C "$r" checkout -q -b feat/x
expect_deny "unarmed: push refspec HEAD:master from feat/x" \
  "$(mk_payload "git push origin HEAD:master" "$r")" "protected branch"
expect_deny "unarmed: push refspec :master (a delete) from feat/x" \
  "$(mk_payload "git push origin :master" "$r")" "protected branch"
expect_deny "unarmed: push --all from feat/x" \
  "$(mk_payload "git push --all origin" "$r")" "Refusing a push with '--all'"
expect_allow "unarmed: push origin HEAD from feat/x moves feat/x" \
  "$(mk_payload "git push origin HEAD" "$r")"
expect_allow "unarmed: push -u origin HEAD from feat/x" \
  "$(mk_payload "git push -u origin HEAD" "$r")"
expect_allow "unarmed: push origin +HEAD from feat/x" \
  "$(mk_payload "git push origin +HEAD" "$r")"
expect_allow "unarmed: push origin @ from feat/x" \
  "$(mk_payload "git push origin @" "$r")"
expect_allow "unarmed: push origin head from feat/x" \
  "$(mk_payload "git push origin head" "$r")"
expect_allow "unarmed: push origin HEAD~0 from feat/x" \
  "$(mk_payload "git push origin HEAD~0" "$r")"

# --- 9b. UNARMED, round 2 regression: the literal push grammar. A push whose
#         every refspec is a literal that is not a protected name is ALLOWED
#         from any branch (the release flow's tag push, the sync agents'
#         feature pushes), and a push with no refspec at all from a protected
#         branch is refused because push.default decides what moves. ---
u="$TMP_ROOT/unarmed-push"; new_repo "$u"; adopt "$u"
expect_allow "unarmed: a tag push from master is a literal refspec that is not protected" \
  "$(mk_payload "git push origin v0.11.0" "$u")"
expect_allow "unarmed: pushing a feature branch by name from master" \
  "$(mk_payload "git push origin feat/x" "$u")"
expect_allow "unarmed: pushing a feature branch with -u from master" \
  "$(mk_payload "git push -u origin feat/x" "$u")"
expect_allow "unarmed: deleting a feature branch on the remote from master" \
  "$(mk_payload "git push origin --delete feat/old" "$u")"
expect_deny "unarmed: a bare push from master names no refspec" \
  "$(mk_payload "git push" "$u")" "no refspec"
expect_deny "unarmed: push --tags from master names no branch refspec" \
  "$(mk_payload "git push --tags" "$u")" "no refspec"
expect_deny "unarmed: push --follow-tags from master names no refspec" \
  "$(mk_payload "git push --follow-tags origin" "$u")" "no refspec"
expect_deny "unarmed: a non-literal refspec cannot be read" \
  "$(mk_payload 'git push origin $BRANCH' "$u")" "not a literal refspec"
expect_deny "unarmed: a glob refspec cannot be read" \
  "$(mk_payload "git push origin refs/heads/*:refs/heads/*" "$u")" "not a literal refspec"
# #850: HEAD and @ name the current branch without spelling it, so a bare one
# from a protected checkout moves that branch. Refused where a push with no
# refspec is; HEAD:<feature> names its destination and stays allowed.
expect_deny "unarmed: push origin HEAD from master moves master" \
  "$(mk_payload "git push origin HEAD" "$u")" "feature branch" "'HEAD'"
expect_deny "unarmed: push -u origin HEAD from master moves master" \
  "$(mk_payload "git push -u origin HEAD" "$u")" "feature branch"
expect_deny "unarmed: push origin +HEAD from master moves master" \
  "$(mk_payload "git push origin +HEAD" "$u")" "feature branch"
expect_deny "unarmed: push origin @ from master moves master" \
  "$(mk_payload "git push origin @" "$u")" "feature branch"
# The same source spelled another way: git resolves `head` on a
# case-insensitive filesystem, and a revision suffix still names the commit.
# `~`, `^` and `@{` cannot appear in a ref name; a branch literally named
# `head` in some letter case is the accepted cost, pushed as `head:head`.
for _s in head Head +head 'HEAD~0' '@~0' '@^0' 'hEAD^0'; do
  expect_deny "unarmed: push origin $_s from master names the current branch by reference" \
    "$(mk_payload "git push origin $_s" "$u")" "feature branch"
done
# The brace spellings are already refused as non-literal refspecs, from any branch.
for _s in 'HEAD^{}' 'HEAD@{0}' '@{0}'; do
  expect_deny "unarmed: push origin $_s from master stays refused as a non-literal refspec" \
    "$(mk_payload "git push origin $_s" "$u")" "not a literal refspec"
done
for _s in head-fix HEADLINE @x at@home head@home 'HEAD:feat/x' '@:feat/x' 'head:feat/x' 'head:head'; do
  expect_allow "unarmed: push origin $_s from master is not the current branch by reference" \
    "$(mk_payload "git push origin $_s" "$u")"
done
expect_allow "unarmed: push origin HEAD:feat/x from master names its destination" \
  "$(mk_payload "git push origin HEAD:feat/x" "$u")"
expect_allow "unarmed: push origin HEAD:refs/heads/feat/x from master names its destination" \
  "$(mk_payload "git push origin HEAD:refs/heads/feat/x" "$u")"
git -C "$u" checkout -q -b feat/u
# H7 (round-2 N7): a push with no refspec is not readable from a FEATURE
# branch either. push.default=upstream with branch.<x>.merge on master, a
# remote.*.push refspec, or plain `matching` all send a feature branch onto
# master, and this hook reads none of them: it refuses the push whatever they
# say (ADR 0029). push.default lives in the person's global config on most
# boxes, so the "unset" cases run with a HOME of their own.
mkdir -p "$TMP_ROOT/nohome"
HOOK_ENV=(HOME="$TMP_ROOT/nohome" XDG_CONFIG_HOME="$TMP_ROOT/nohome/.config" GIT_CONFIG_NOSYSTEM=1)
expect_deny "unarmed: a bare push from a feature branch, push.default unset" \
  "$(mk_payload "git push" "$u")" "no refspec"
expect_deny "unarmed: push --tags from a feature branch, push.default unset" \
  "$(mk_payload "git push --tags" "$u")" "no refspec"
HOOK_ENV=()
git -C "$u" config push.default matching
expect_deny "unarmed: push.default=matching pushes every same-named branch" \
  "$(mk_payload "git push" "$u")" "no refspec"
git -C "$u" config push.default current
expect_deny "ACCEPTED FALSE DENY, unarmed: a bare push under push.default=current" \
  "$(mk_payload "git push" "$u")" "no refspec"
expect_deny "ACCEPTED FALSE DENY, unarmed: push.default=current, push --tags" \
  "$(mk_payload "git push --tags" "$u")" "no refspec"
git -C "$u" config remote.origin.push refs/heads/feat/u:refs/heads/master
expect_deny "unarmed: a remote.<name>.push refspec decides instead" \
  "$(mk_payload "git push" "$u")" "no refspec"
git -C "$u" config --unset remote.origin.push
git -C "$u" config push.default simple
git -C "$u" config branch.feat/u.merge refs/heads/master
expect_deny "unarmed: push.default=simple with the upstream on master" \
  "$(mk_payload "git push" "$u")" "no refspec"
git -C "$u" config branch.feat/u.merge refs/heads/feat/u
expect_deny "ACCEPTED FALSE DENY, unarmed: push.default=simple with the upstream on the same branch" \
  "$(mk_payload "git push" "$u")" "no refspec"
git -C "$u" config push.default upstream
expect_deny "unarmed: push.default=upstream is not readable, whatever the upstream is" \
  "$(mk_payload "git push" "$u")" "no refspec"
git -C "$u" config --unset push.default
git -C "$u" config --unset branch.feat/u.merge
expect_allow "unarmed: naming the branch is always readable" \
  "$(mk_payload "git push origin feat/u" "$u")"

# #875: git sends a refspec with no `:` through remote.<name>.push, so a named
# branch can land on a protected one. Refused when any remote has that key,
# whichever one is named, since a URL can name it too.
m="$TMP_ROOT/unarmed-pushmap"; new_repo "$m"; adopt "$m"
git -C "$m" checkout -q -b feat/m
git -C "$m" remote add origin "$TMP_ROOT/pushmap-origin.git"
git -C "$m" remote add other "$TMP_ROOT/pushmap-other.git"
for _s in 'origin feat/m' 'origin v1' '../x.git feat/m'; do
  expect_allow "unarmed: push $_s with no remote.*.push set" \
    "$(mk_payload "git push $_s" "$m")"
done
git -C "$m" config remote.origin.push refs/heads/feat/m:refs/heads/master
for _s in 'origin feat/m' '-u origin feat/m' 'origin refs/heads/feat/m' 'origin HEAD' \
  'origin v1' 'origin feat/m:feat/m feat/n' \
  '../x.git feat/m' 'other feat/m' \
  '--delete origin feat/m' 'origin tag v1'; do
  expect_deny "unarmed: push $_s with remote.origin.push set names no destination" \
    "$(mk_payload "git push $_s" "$m")" "remote.origin.push" "<branch>:<branch>"
done
for _s in 'origin feat/m>/dev/null' '$R feat/m' 'origin feat/m:feat/m >& - feat/n'; do
  expect_deny "unarmed: push $_s with remote.origin.push set holds a word this hook cannot read" \
    "$(mk_payload "git push $_s" "$m")" "not a literal refspec"
done
for _s in 'origin feat/m:feat/m' '-u origin feat/m:feat/m 2>&1' 'origin feat/m:feat/m > out.log' \
  'origin feat/m:feat/m 2>/dev/null' 'origin v1:v1' 'other feat/m:feat/m'; do
  expect_allow "unarmed: push $_s names its destination" \
    "$(mk_payload "git push $_s" "$m")"
done
git -C "$m" checkout -q master
expect_deny "unarmed: a feature-branch push from master is remapped all the same" \
  "$(mk_payload "git push origin feat/m" "$m")" "remote.origin.push"

# #899: push.default=upstream (`tracking` is its old spelling) sends a branch
# named with no destination to branch.<name>.merge. The hook does not look that
# up: under either value a refspec with no `:` is refused, HEAD, @, a tag and a
# `+` spelling included, which git leaves alone.
p="$TMP_ROOT/unarmed-upstream"; new_repo "$p"; adopt "$p"
git -C "$p" checkout -q -b feat/p
git -C "$p" config branch.feat/p.merge refs/heads/master
git -C "$p" config branch.feat/n.merge refs/heads/feat/n
for _pd in upstream tracking; do
  git -C "$p" config push.default "$_pd"
  for _s in 'origin feat/p' '-u origin feat/p' 'origin heads/feat/p' 'origin refs/heads/feat/p' \
    'origin feat/n feat/p' 'other feat/p 2>&1'; do
    expect_deny "unarmed: push $_s under push.default=$_pd follows the upstream onto master" \
      "$(mk_payload "git push $_s" "$p")" "push.default is set"
  done
done
for _s in 'origin feat/n' 'origin HEAD' 'origin @' 'origin +feat/p' 'origin v1'; do
  expect_deny "ACCEPTED FALSE DENY, unarmed: push $_s under push.default=upstream names no destination" \
    "$(mk_payload "git push $_s" "$p")" "push.default is set" "<branch>:<branch>"
done
for _s in 'origin feat/p:feat/p' 'origin :feat/p' 'origin v1:v1'; do
  expect_allow "unarmed: push $_s under push.default=upstream is not remapped to master" \
    "$(mk_payload "git push $_s" "$p")"
done
# No word exempts a refspec: `tag x:y` leaves the next word a branch.
expect_deny "unarmed: push origin tag x:y feat/p under push.default=upstream still sends feat/p to master" \
  "$(mk_payload "git push origin tag x:y feat/p" "$p")" "push.default is set"
# So a delete or a tag of that name, which moves no branch, is refused too.
for _s in '-d origin feat/p' '--delete origin feat/p' 'origin --delete feat/p' 'origin tag feat/p'; do
  expect_deny "ACCEPTED FALSE DENY: push $_s under push.default=upstream (#899)" \
    "$(mk_payload "git push $_s" "$p")" "push.default is set"
done
git -C "$p" config push.default simple
expect_allow "unarmed: push.default=simple leaves a named branch alone" \
  "$(mk_payload "git push origin feat/p" "$p")"

# #899: a redirection is not a refspec, so it cannot stand in for one.
q="$TMP_ROOT/unarmed-redirect"; new_repo "$q"; adopt "$q"
for _s in 'origin 2>&1' 'origin > out.log' 'origin 2>/dev/null' 'origin >> out.log 2>&1' '> out.log'; do
  expect_deny "unarmed: push $_s from master names no refspec" \
    "$(mk_payload "git push $_s" "$q")" "no refspec"
done
for _s in 'origin >out.log' 'origin >& out.log' 'origin >| out.log'; do
  expect_deny "unarmed: push $_s from master holds a redirection this hook does not read" \
    "$(mk_payload "git push $_s" "$q")" "redirection"
done
expect_deny "unarmed: a redirection in the remote's place" \
  "$(mk_payload "git push >x master" "$q")" "not a literal refspec"
for _s in 'origin v1 2>&1' 'origin feat/q > out.log' '-u origin feat/q 2>/dev/null'; do
  expect_allow "unarmed: push $_s from master names its refspec" \
    "$(mk_payload "git push $_s" "$q")"
done
# #913, #916: an option that takes a value is refused in any spelling, since
# its value could be read as a remote or a refspec.
for _s in '-o ci.skip origin v1' '-o "a b" origin' '-""o a origin' '-fo x origin' '--push-o x origin' \
  '--push-option={a,origin} v1' '--repo x origin' '--receive-pack x origin' '--exec x origin' \
  '--recurse-submodules check origin'; do
  expect_deny "unarmed: push $_s holds an option that takes a value" \
    "$(mk_payload "git push $_s" "$q")" "flags that take no value"
done
git -C "$q" checkout -q -b feat/q
git -C "$q" config push.default current
expect_allow "unarmed: a long flag with an o in it is not a push option" \
  "$(mk_payload "git push --force --follow-tags -u origin feat/q" "$q")"
expect_deny "ACCEPTED FALSE DENY, unarmed: a redirected bare push under push.default=current" \
  "$(mk_payload "git push origin 2>&1" "$q")" "no refspec"

# #920: three spellings that hid where a push goes: a redirection glued to the
# refspec, a process substitution, whose words git never receives, and a `-c`,
# which can set the config that picks the destination. Each is a word the push
# scan does not read, so each is refused.
g="$TMP_ROOT/unarmed-920"; new_repo "$g"; adopt "$g"
git -C "$g" config push.default simple
for _s in 'master>/dev/null' 'HEAD>/dev/null' '+HEAD>>log' '@~0>log' ':master>&2' 'v1 refs/heads/master>log'; do
  expect_deny "unarmed: push origin $_s from master hides no ref behind its redirection" \
    "$(mk_payload "git push origin $_s" "$g")" "not a literal refspec"
done
for _s in 'origin > >(tee log)' 'origin 2> >(grep x)' 'origin feat/p > >(tee log)' \
  'origin feat/p 2>&1 > >(tee log; cat)' 'origin <(echo feat/p)'; do
  expect_deny "unarmed: push $_s holds a process substitution" \
    "$(mk_payload "git push $_s" "$g")" "redirection"
done
git -C "$g" checkout -q -b feat/p
git -C "$g" config branch.feat/p.merge refs/heads/master
expect_deny "unarmed: push origin feat/x:master>log names master in front of its redirection" \
  "$(mk_payload "git push origin feat/x:master>log" "$g")" "not a literal refspec"
for _s in 'push.default=upstream' 'remote.origin.push=refs/heads/feat/p:refs/heads/master' \
  'branch.feat/p.merge=refs/heads/master' 'push.default=simple' 'PUSH.default=upstream' \
  '"push.default=upstream"' "pu'sh'.default=upstream" '$cfg' 'http.postBuffer=1 -c push.default=upstream' \
  'push.default=upstream -c http.postBuffer=1' '{push.default=upstream,user.name=x}'; do
  expect_deny "unarmed: -c $_s on a push can pick its destination" \
    "$(mk_payload "git -c $_s push origin feat/p" "$g")" "config on the command line"
done
for _s in '"user.name=A; B" -c $cfg' 'user.name=$(git config "a b") -c "$cfg"'; do
  expect_allow "RESIDUE, unarmed: a separator or a blank inside -c $_s hides it from the push" \
    "$(mk_payload "git -c $_s push origin feat/p" "$g")"
done
expect_deny "unarmed: a quoted -c on a push is still a -c" \
  "$(mk_payload "git '-c' push.default=upstream push origin feat/p" "$g")" "config on the command line"
_ce="--config-""env"
for _s in "$_ce=push.default=V" "$_ce push.default=V"; do
  expect_deny "unarmed: $_s on a push is refused by the disable list" \
    "$(mk_payload "git $_s push origin feat/p" "$g")" "disables or moves"
done
for _s in 'git push origin feat/p:feat/p' 'git push -u origin feat/p > log 2>&1' \
  'git push origin feat/p 2>&1 | tail -3' 'git push origin feat/p >/dev/null' \
  'git push origin feat/p > log 2>&1' 'git push origin feat/p 2>&1 | tail -2' \
  'grep -c x f; git push origin feat/p' 'bash -c "ls" && git push origin feat/p' \
  'git -c push.default=upstream status && git push origin feat/p' \
  'diff <(git log -1) <(ls) && git push origin feat/p' 'git push origin feat/p; cat <(git status)' \
  'echo "a <(#920)" && git push origin feat/p'; do
  expect_allow "unarmed, #920: $_s" "$(mk_payload "$_s" "$g")"
done
for _s in 'git push origin feat/p>/dev/null' 'git push origin HEAD:feat/p>log' 'git -c http.postBuffer=1 push origin feat/p' \
  'git -c user.name=x push origin feat/p' 'git -c "user.name=A push.x B" push origin feat/p' \
  'git -c credential.helper= -c http.extraHeader="A: $T" push origin feat/p'; do
  expect_deny "ACCEPTED FALSE DENY, unarmed: $_s" "$(mk_payload "$_s" "$g")"
done
# A linked worktree, since creating a branch in a main checkout is refused anyway.
git -C "$g" worktree add "$TMP_ROOT/unarmed-920-wt" -b feat/wt >/dev/null 2>&1
for _s in 'git switch -c feat/x && git push -u origin feat/x' 'git checkout -b feat/x && git push -u origin feat/x' \
  'git --no-pager switch -c "feat/x" && git push -u origin feat/x' 'git switch -c "$B" && git push origin feat/p' \
  'git switch -c push.x && git push origin push.x'; do
  expect_allow "unarmed, #920, in a worktree: $_s" "$(mk_payload "$_s" "$TMP_ROOT/unarmed-920-wt")"
done
# What the guard refused before #920 is still refused, for the same reason: a
# `-c` or a `<(` near these commands must not hide them from the other scans.
_am="$_cm --am""end"; _gp="git pu""sh"; _up="update-""ref refs/heads/master"
for _b in feat/p master; do
  git -C "$g" checkout -q "$_b"
  for _s in "echo '<(#'; $_gp origin master" "grep -n '>(#' f; $_gp origin feat/p:master" \
    "bash -m -c \"$_gp origin master\"" \
    "bash -m -c \"\$(cat s.sh)\" \"run -c x\"; $_gp origin master; echo \"done\""; do
    expect_deny "unarmed, on $_b: $_s stays in view" "$(mk_payload "$_s" "$g")" "targets protected branch 'master'"
  done
  # The word behind a bare -m is dropped as its value, whatever command the flag
  # belongs to. Nobody types that by accident (ADR 0029).
  _s="bash -m -c \"\$(cat s.sh)\" -m $_gp origin master"
  expect_allow "RESIDUE, unarmed, on $_b: $_s" "$(mk_payload "$_s" "$g")"
  # An empty option value vanishes with its quotes, so the word behind it is read
  # as the value, and the verb with it is none of git's own.
  for _s in 'git -C "" -c push.default=upstream push origin feat/p' \
    'git -C "" -c remote.origin.push=refs/heads/feat/p:refs/heads/master push origin feat/p' \
    "git -C \"\" -c push.default=x $_up feat/p" 'git -C "" -c push.default=x branch -f master feat/p'; do
    expect_deny "unarmed, on $_b: $_s" "$(mk_payload "$_s" "$g")" "cannot tell what it does"
  done
  expect_deny "unarmed, on $_b: git --namespace \"\" -c push.default=upstream, then a push, stays unreadable" \
    "$(mk_payload 'git --namespace "" -c push.default=upstream push origin feat/p' "$g")"
  expect_deny "unarmed, on $_b: a -c read as a redirection's target is not read" \
    "$(mk_payload "$_gp origin 2> -c feat/p:master log" "$g")" "not a literal refspec"
done
expect_deny "unarmed, on master: a commit behind a quoted <(# is read" \
  "$(mk_payload "echo \"a <(#920)\" && git $_am" "$g")" "Refusing to commit on 'master'"
expect_deny "unarmed, on master: a redirected push with only a flag's value left names no refspec" \
  "$(mk_payload "$_gp origin > \"\" -c x y" "$g")"
git -C "$g" checkout -q feat/p
# Armed, pre-push sees the destination git resolved, so none of it is refused.
if [[ -n "$GIT_NEW_DIR" ]]; then
  HOOK_PATH_PREFIX="$GIT_NEW_DIR"
  g="$TMP_ROOT/armed-920"; new_repo "$g"; adopt "$g"; arm_floor "$g" feat/p
  git -C "$g" checkout -q feat/p
  for _s in 'git push origin feat/x:master>log' 'git push origin > >(tee log)' \
    'git -c push.default=upstream push origin feat/p' 'git -c $cfg push origin feat/p'; do
    expect_allow "armed, the floor decides: $_s" "$(mk_payload "$_s" "$g")"
  done
  git -C "$g" checkout -q master
  expect_allow "armed, on master: a commit behind a quoted <(# is git's to refuse" \
    "$(mk_payload "echo \"a <(#920)\" && git $_am" "$g")"
  HOOK_PATH_PREFIX=''
else
  skip "armed: the #920 pushes are left to the floor" "no git >= 2.28 on this box"
fi

# #934, #940, #941, #945, #946: five shapes an older reading of a command did
# not see. The command is read once now, with only whole comment lines dropped,
# so most are still refused; a RESIDUE row is one that is not, and ADR 0029
# lists it. Every case runs in both states, on both branches where the branch
# decides.
_sp="send-""pack"; _nv="--no-""verify"; _hp="hooks""Path"
_r5="$TMP_ROOT/unarmed-934"; new_repo "$_r5"; adopt "$_r5"
git -C "$_r5" config push.default simple; git -C "$_r5" branch feat/p
_a5="$TMP_ROOT/armed-934"; new_repo "$_a5"; adopt "$_a5"; arm_floor "$_a5" feat/p
_states=(unarmed)
if [[ -n "$GIT_NEW_DIR" ]]; then _states+=(armed); else
  skip "armed: a quoted # and send-pack are refused, the rest is the floor's" "no git >= 2.28 on this box"
fi
_on() { # <state> <branch> -> sets g, and the git the hook sees
  HOOK_PATH_PREFIX=''; g="$_r5"
  if [[ "$1" == armed ]]; then HOOK_PATH_PREFIX="$GIT_NEW_DIR"; g="$_a5"; fi
  git -C "$g" checkout -q "$2"
}
# What moves a branch: refused where the floor is not armed, and git's own hooks
# decide it where it is.
_unarmed_deny() { # <state> <label> <payload> [reason ...]
  local st="$1"; shift
  if [[ "$st" == armed ]]; then expect_allow "$1 (git decides)" "$2"; else expect_deny "$@"; fi
}
for _st in "${_states[@]}"; do
  # #940: every way a word can start with a `#` that is no comment.
  _on "$_st" master
  for _s in 'echo "#1"; ' "echo '#1' && " 'echo "a #1"; ' 'echo \#1; ' 'echo \\#1; ' 'echo \"#1; ' 'echo "x "#1; ' \
    $'echo "a\n #1"; ' $'echo "a \\\n#1"; ' $'echo \'a\n# b\' | ' "echo '\"' \" #1\"; " \
    'echo a\ #1; ' $'echo a\\ \\\n#1; ' 'echo ${x:- #1}; ' 'echo `echo a` "b" c\ #1; '; do
    _unarmed_deny "$_st" "$_st, on master, #940: a commit behind $_s" \
      "$(mk_payload "${_s}git $_cm -m x" "$g")" "Refusing to commit on 'master'"
  done
  _on "$_st" feat/p
  for _s in "$_gp $_nv origin feat/p" "git $_cm $_nv -m x" "git $_up HEAD~1" "git config core.$_hp /x"; do
    expect_deny "$_st, #940: echo \"#1\"; $_s" "$(mk_payload "echo \"#1\"; $_s" "$g")" "disables or moves"
    expect_deny "$_st, #940: echo a\\ #1; $_s" "$(mk_payload "echo a\\ #1; $_s" "$g")" "disables or moves"
    expect_deny "ACCEPTED FALSE DENY, $_st, #940, a real comment: echo a #1; $_s" "$(mk_payload "echo a #1; $_s" "$g")" "disables or moves"
  done
  # The shell's blanks are the space and the tab: behind any other a `#` is
  # text. Here CR, VT, FF, a no-break space and U+3000.
  for _s in '\r' '\v' '\f' '\302\240' '\343\200\200'; do
    printf -v _blank "$_s"
    expect_deny "$_st, #940: echo a$_s#1; git $_cm $_nv" \
      "$(mk_payload "echo a${_blank}#1; git $_cm $_nv -m x" "$g")" "disables or moves"
    expect_deny "$_st, #940: echo a$_s#1; git replace" \
      "$(mk_payload "echo a${_blank}#1; git replace a b" "$g")"
  done
  expect_deny "ACCEPTED FALSE DENY, $_st, #940, a real comment: a tab before the #" \
    "$(mk_payload "echo a"$'\t'"#1; git $_cm $_nv -m x" "$g")" "disables or moves"
  for _s in "echo \"#1\"; $_gp origin feat/p" "echo \"#1\"; git $_cm -m 'fix #2'" \
    $'echo "a"\n'"# git $_cm $_nv" $'echo "a"\n'"# git $_cm $_nv"$'\necho "b"' $'# don\'t\n'"git status"; do
    expect_allow "$_st, #940, a real comment or a harmless command: $_s" "$(mk_payload "$_s" "$g")"
  done
  for _s in "echo \"a\" # git $_cm $_nv" "echo \$x # git $_cm $_nv" "git status # $_gp $_nv origin master"; do
    expect_deny "ACCEPTED FALSE DENY, $_st: a comment that is not a line of its own: $_s" \
      "$(mk_payload "$_s" "$g")" "disables or moves"
  done
  # #945: no hook runs for send-pack, so nothing it stands behind excuses it.
  for _s in "git $_sp origin feat/p:feat/p" "git $_sp origin feat/p:master>log" "git $_sp origin master>log" \
    "git $_sp --all origin" "git -C \"\" $_sp origin master" "bash -c 'git $_sp origin master'" \
    "git 2>&1 $_sp origin master" "echo \"#1\"; git $_sp origin master" "echo a\\ #1; git $_sp origin master" \
    "git -c \"alias.sp=!git $_sp\" sp origin feat/p:master"; do
    expect_deny "$_st, #945: $_s" "$(mk_payload "$_s" "$g")" "git runs no hook for it" "Use git push"
  done
  # The word is found where it stands behind a git in one clause, as a word.
  for _s in "git --namespace \"a;b\" $_sp origin master" "sh -c \"git -C 'a;b' $_sp origin master\"" "git>log $_sp origin master"; do
    expect_allow "RESIDUE, $_st, #945: $_s" "$(mk_payload "$_s" "$g")"
  done
  for _s in "git -C \$(a; b) $_sp origin master" "git $_sp>log origin master" "git -c alias.sp=$_sp sp origin feat/p:master" \
    "git -c 'alias.sp=$_sp' sp origin feat/p:master" "git >|log $_sp origin master" "git 2>|log $_sp origin master" \
    "git -C . >| log $_sp origin master" "bash -c 'git >|log $_sp origin master'"; do
    if [[ "$_st" == armed ]]; then expect_allow "RESIDUE, armed, #945: $_s" "$(mk_payload "$_s" "$g")"
    else expect_deny "unarmed, #945: $_s" "$(mk_payload "$_s" "$g")" "not one of git's own commands"; fi
  done
  for _s in "git $_cm -m 'refuse git $_sp everywhere'" "man $_sp; git status" "git status; man $_sp" \
    "git add builtin/$_sp.c" "git -c alias.x=status log" "git >|log status"; do
    # Unarmed, main's grammar already reads that last redirection as an unknown verb.
    [[ "$_st" == unarmed && "$_s" == *'>|'* ]] && continue
    expect_allow "$_st, #945: $_s" "$(mk_payload "$_s" "$g")"
  done
  for _s in "git grep $_sp" "git status # not $_sp" "echo a #1; git $_sp origin master"; do
    expect_deny "ACCEPTED FALSE DENY, $_st: $_s" "$(mk_payload "$_s" "$g")" "git runs no hook for it"
  done
done
# The shapes a floor makes up for: refused unarmed, left to git's hooks armed.
_floor_decides() { # <branch> <command> <reason>
  local st
  for st in "${_states[@]}"; do
    _on "$st" "$1"
    if [[ "$st" == armed ]]; then expect_allow "armed, on $1, the floor decides: $2" "$(mk_payload "$2" "$g")"
    else expect_deny "unarmed, on $1: $2" "$(mk_payload "$2" "$g")" "$3"; fi
  done
}
# #934: a nested shell's -c string.
for _s in "bash -c '$_gp origin master'" "bash -c \"$_gp origin master\"" "sh -c '$_gp origin feat/p:master'" \
  "/bin/zsh -e -c '$_gp origin master'" "dash -c \"$_gp origin master\"" "ksh -c '$_gp origin master'" \
  "bash -o pipefail -c '$_gp origin master'" "bash -eo pipefail -c '$_gp origin master'" "bash 2>/dev/null -c '$_gp origin master'" \
  "bash -c \"sh -c '$_gp origin master'\"" "bash -c git\\ push\\ origin\\ master" \
  "bash -c 'echo \"#1\"; $_gp origin master'" "bash -c '$_gp origin master' -c x"; do
  _floor_decides feat/p "$_s" "targets protected branch 'master'"
done
for _st in "${_states[@]}"; do # an ANSI-C \n is a letter once its backslash goes
  _on "$_st" feat/p
  expect_allow "RESIDUE, $_st, on feat/p: bash -c \$'ls\\n$_gp origin master'" "$(mk_payload "bash -c \$'ls\\n$_gp origin master'" "$g")"
done
_floor_decides master "bash -c 'git $_cm -m x'" "Refusing to commit on 'master'"
_floor_decides master "sh -c 'git merge feat/p'" "writes onto a protected branch"
# #941: an option whose value is an empty word, or one that is only blanks. The
# word goes with its quotes, so the verb behind it is read as the value: no
# ordinary command is spelled so, and ADR 0029 lists it.
for _st in "${_states[@]}"; do
  _on "$_st" master
  for _s in '-C ""' "-C ''" '--namespace ""' "-C \"\"''" '--namespace " "' '--namespace \ '; do
    expect_allow "RESIDUE, $_st, on master, #941: git $_s $_cm -m x" "$(mk_payload "git $_s $_cm -m x" "$g")"
  done
  _s="git -C \"\" -c user.name=x $_cm -m x"
  _unarmed_deny "$_st" "$_st, on master, #941: $_s" "$(mk_payload "$_s" "$g")" "cannot tell what it does"
  _on "$_st" feat/p
  for _s in "git -C \"\" update-""ref refs/remotes/origin/master HEAD" "git -C \"\" $_up HEAD~1" 'git -C "" replace a b'; do
    if [[ "$_st" == armed ]]; then expect_allow "RESIDUE, armed, #941: $_s" "$(mk_payload "$_s" "$g")"
    else expect_deny "unarmed, #941: $_s" "$(mk_payload "$_s" "$g")" "cannot tell what it does"; fi
  done
  expect_allow "RESIDUE, $_st, #941: git --namespace \"\" replace" "$(mk_payload 'git --namespace "" replace' "$g")"
  _s="git --namespace ' ' $_up HEAD~1"
  if [[ "$_st" == armed ]]; then expect_allow "RESIDUE, armed, #941: $_s" "$(mk_payload "$_s" "$g")"
  else expect_deny "unarmed, #941: $_s" "$(mk_payload "$_s" "$g")"; fi
  expect_allow "$_st, on feat/p: git -C \"\" $_cm -m x" "$(mk_payload "git -C \"\" $_cm -m x" "$g")"
done
# #946: a redirection whose target is not one plain word.
for _s in '>! log' '>>"my log"' '>& "my log"' '> "`date +%F`.log"'; do
  _floor_decides master "$_gp origin $_s" "not a literal refspec"
done
# A second word in a file's name, once its quotes are gone, reads as the refspec.
for _st in "${_states[@]}"; do
  _on "$_st" master
  for _s in '> `date`.log' '> "my log"' "> 'my log'" '> my\ log' '> "a (b).log" 2>&1' '> "push(1).log"' '> "a(1) b.log"' '> a\(1\).log' \
    '> a\`1.log' '> "a\"b c"' '> "a\"b(1)"'; do
    expect_allow "RESIDUE, $_st, on master, #946: $_gp origin $_s" "$(mk_payload "$_gp origin $_s" "$g")"
  done
  _s="bash -c \"$_gp origin > \\\"my log\\\"\""
  expect_allow "RESIDUE, $_st, on master, #946: $_s" "$(mk_payload "$_s" "$g")"
done
# A quoted `>` hides nothing behind it.
for _s in 'echo "x >l";(' 'echo "a > b"; ('; do
  _floor_decides feat/p "${_s}bash -c \"$_gp origin master\")" "targets protected branch 'master'"
  _floor_decides master "${_s}git -C . $_cm -m x)" "Refusing to commit on 'master'"
done
_floor_decides feat/p "echo \"a > b\"; bash -c \"$_gp origin master\"" "targets protected branch 'master'"
_floor_decides master "echo \"a -> b\"; git -C . $_cm -m x" "Refusing to commit on 'master'"
for _st in "${_states[@]}"; do
  for _b in feat/p master; do
    _on "$_st" "$_b"
    for _s in "bash -c 'git -c user.name=x push origin feat/p'" "$_gp origin feat/p >! log"; do
      _unarmed_deny "$_st" "ACCEPTED FALSE DENY, unarmed, on $_b: $_s" "$(mk_payload "$_s" "$g")"
    done
    for _s in "bash -c '$_gp origin feat/p'" "bash -c \"ls\" && $_gp origin feat/p" \
      "echo \"a > b\"; bash -c \"$_gp origin feat/p\"" "bash -c 'git status'" 'git -C "" status' "sed -i '' s/a/b/ f && $_gp origin feat/p" 'git --namespace " " log -1' \
      "$_gp origin feat/p > \"my log\"" "$_gp origin feat/p > \"push(1).log\"" "$_gp origin feat/p > \"\$LOG\"x 2>&1"; do
      # The last names a computed word, which main's grammar already refuses unarmed.
      [[ "$_st" == unarmed && "$_s" == *LOG* ]] && continue
      expect_allow "$_st, on $_b, harmless: $_s" "$(mk_payload "$_s" "$g")"
    done
  done
done
HOOK_PATH_PREFIX=''
# A `direct` repo keeps the disable list, and its send-pack.
g="$TMP_ROOT/direct-934"; new_repo "$g"; adopt "$g" '{"branchPolicy":"direct"}'
expect_deny "direct, #940: a hooks-path write behind a quoted #" \
  "$(mk_payload "echo \"#1\"; git config core.$_hp /x" "$g")" "disables or moves"
for _s in "bash -c '$_gp origin master'" "git $_sp origin master" "bash -c 'git $_sp origin master'"; do
  expect_allow "direct: $_s" "$(mk_payload "$_s" "$g")"
done

# #961: what hid a command that is refused in every state and on any branch: a
# commit past its hooks, a replace ref or an update-ref. A RESIDUE row is a
# spelling that still does, and that nobody types by accident (ADR 0029).
_dm="disables or moves"
for _st in "${_states[@]}"; do
  if [[ "$_st" == armed ]]; then _on armed master; else _on unarmed feat/p; fi
  # A comment ends at its newline, backslash or not.
  for _s in "git $_cm $_nv -m x" 'git replace a b' "bash -c \$'git replace a b'"; do
    for _t in $'# note \\\n' $'ls # note \\\n' $'# one \\\n# two \\\n# three \\\n' $'# note \\\\\n' $'# don\'t \\\n'; do
      expect_deny "$_st, #961: behind a comment that ends in a backslash: $_t$_s" "$(mk_payload "$_t$_s" "$g")" "$_dm"
    done
  done
  # A `#` in a heredoc the shell expands, or in a ${...} opened above it.
  for _s in $'cat <<-EOF\n\ta # b # `git replace a b`\n\tEOF' $'cat <<EOF\n# $(git \\\nreplace a b)\nEOF' \
    $'echo ${x:-${y}\n a #1}; git replace a b'; do
    expect_deny "$_st, #961: a # that starts no comment: $_s" "$(mk_payload "$_s" "$g")" "$_dm"
  done
  for _s in $'cat > f <<EOF\n# $(git '"$_cm $_nv"$' -m x)\nEOF' $'cat > f <<EOF\n# $(git replace a b)\nEOF' \
    $'echo ${x:-\n#1}; git '"$_cm $_nv -m x" $'echo ${x:-\n#1}; git replace a b'; do
    expect_allow "RESIDUE, $_st, #961: a line that starts with a # and is no comment: $_s" "$(mk_payload "$_s" "$g")"
  done
  # A path with a blank in it is one word.
  for _s in "-C \"a log\" $_up HEAD~1" '-C "a log" replace a b' "-C 'a log' replace a b" '-C a\ log replace a b'; do
    expect_deny "$_st, #961: git $_s" "$(mk_payload "git $_s" "$g")" "$_dm"
  done
  # Any other option's value with a blank in it, or a path with a separator, is
  # read as more words.
  for _s in '-C "a;b" replace a b' \
    '-C a\;b replace a b' '--namespace "a log" replace a b' '-c "user.name=a log" replace a b' '--work-tree="a log" replace a b' \
    '"-C" "a log" replace a b'; do
    expect_allow "RESIDUE, $_st, #961: git $_s" "$(mk_payload "git $_s" "$g")"
  done
  expect_deny "$_st, #961: git -C \`pwd\` replace a b" "$(mk_payload 'git -C `pwd` replace a b' "$g")"
  # A computed one hides its verb too; unarmed, the reader refuses what it cannot read.
  for _s in "git -C \"\$(pwd)\" $_up HEAD~1" 'git -C "$(pwd)" replace a b' 'git -C $(pwd) replace a b' 'git -C "$(dirname "$(pwd)")" replace a b' \
    'git -C ${x:-a log} replace a b' 'git --git-dir="$(pwd)/.git" replace a b' 'git -C "$(pwd)" -c "user.name=a log" replace a b' \
    'git --no-pager -C "$(pwd)" --literal-pathspecs replace a b' 'git >log replace a b' 'git 2>/dev/null replace a b' \
    'git -C . 2>&1 replace a b' 'git replace>log a b'; do
    if [[ "$_st" == armed ]]; then expect_allow "RESIDUE, armed, #961: $_s" "$(mk_payload "$_s" "$g")"
    else expect_deny "unarmed, #961: $_s" "$(mk_payload "$_s" "$g")"; fi
  done
  # A redirection glued to the word git, or to a ref, is read as part of it.
  expect_deny "$_st, #961: git -C .>log replace a b" "$(mk_payload 'git -C .>log replace a b' "$g")"
  for _s in 'git>log replace a b' 'git&>log replace a b' 'git>|log replace a b' 'git>"my log" replace a b' 'git>&2 replace a b' 'git<f replace a b' \
    "git>log $_up HEAD~1" "git $_up>log HEAD~1" 'git>log -C "$(pwd)" replace a b' "bash -c \$'ls\\ngit replace a b'" \
    "bash -c \$'git\\treplace a b'"; do
    expect_allow "RESIDUE, $_st, #961: $_s" "$(mk_payload "$_s" "$g")"
  done
  # The $ in front of a quoted string is no part of it.
  for _s in "bash -c \$'git config core.$_hp /x'" "bash -c \$'git replace a b'" "bash -c \$'git $_up HEAD~1'" \
    "bash -c \$'git update-""ref refs/remotes/origin/master HEAD'" 'bash -c $"git replace a b"'; do
    expect_deny "$_st, #961: $_s" "$(mk_payload "$_s" "$g")" "$_dm"
  done
  # A configured alias for send-pack.
  git -C "$g" config alias.sp "$_sp"; git -C "$g" config alias.sq "-c x.y=z $_sp --force"
  git -C "$g" config alias.sr "log --oneline"
  for _s in 'git sp origin feat/p:master' 'git -C . sp origin master' 'git sq origin master'; do
    expect_deny "$_st, #961: an alias for $_sp: $_s" "$(mk_payload "$_s" "$g")" "git runs no hook for it"
  done
  _s='git -C "$(pwd)" sp origin master'
  if [[ "$_st" == armed ]]; then expect_allow "RESIDUE, armed, #961: an alias for $_sp: $_s" "$(mk_payload "$_s" "$g")"
  else expect_deny "unarmed, #961: an alias for $_sp: $_s" "$(mk_payload "$_s" "$g")"; fi
  [[ "$_st" == unarmed ]] || expect_allow "$_st, #961: an alias for log" "$(mk_payload 'git sr' "$g")"
  # The innocent neighbour of each.
  for _s in $'# note \\\ngit status' $'cat > f <<\'EOF\'\n# $(git replace a b)\nEOF' \
    $'cat > f <<EOF\n# git replace a b\nEOF' $'echo ${x:-1}\n# git replace a b' 'git log --oneline>log' \
    'git status >log 2>&1' 'git -C "" status &>log' "bash -c \$'git status'" $'# git replace a b, then $(date)\ncat <<EOF\nx\nEOF' \
    $'cat <<EOF\nx\nEOF\n# git replace a b, then $(date)'; do
    expect_allow "$_st, #961, harmless: $_s" "$(mk_payload "$_s" "$g")"
  done
  expect_deny "ACCEPTED FALSE DENY, $_st: a comment line that ends in a backslash (#961)" \
    "$(mk_payload $'# not git '"$_cm $_nv"$' \\\ngit status' "$g")" "$_dm"
done
# So does a commit behind one of these; the floor has it where there is one.
for _st in "${_states[@]}"; do
  _on "$_st" master
  expect_allow "RESIDUE, $_st, on master, #961: git>log $_cm -m x" "$(mk_payload "git>log $_cm -m x" "$g")"
  expect_deny "$_st, on master, #961: a -C path with a blank that is not there" \
    "$(mk_payload "git -C \"a log\" $_cm -m x" "$g")" "does not exist"
done
if [[ -n "$GIT_NEW_DIR" ]]; then
  _on armed feat/p
  for _s in "git -C \"\$(pwd)\" $_cm -m x" "git -C \"\$(git rev-parse --show-toplevel)\" log -1" 'git>log status'; do
    expect_allow "armed, on feat/p, #961: $_s" "$(mk_payload "$_s" "$g")"
  done
fi
HOOK_PATH_PREFIX=''
g="$TMP_ROOT/direct-934"; git -C "$g" config alias.sp "$_sp"
expect_allow "direct, #961: an alias for $_sp" "$(mk_payload 'git sp origin master' "$g")"
expect_allow "RESIDUE, direct, #961: a replace ref behind a computed option value" "$(mk_payload 'git -C "$(pwd)" replace a b' "$g")"
g="$TMP_ROOT/nogithub-961"; new_repo "$g"; adopt "$g" '{"modules":{"github":{"enabled":false}}}'
expect_allow "github module off, #961: a branch made at a computed target is not read as made here" \
  "$(mk_payload 'git -C "$(cat wt)" switch -c feat/n' "$g")"

# #963: which directory a commit runs in is not worked out. Armed, git decides it.
# Unarmed, every checkout the command names counts, a subshell's `cd` included, and
# the payload cwd with them, so a `cd` into another checkout costs a refusal where
# either is on a protected branch. The worktree sits inside the main checkout, so
# a relative path climbs out of one into the other.
_ci="git $_cm -m x"
for _st in "${_states[@]}"; do
  _on "$_st" master
  _w="$g/.claude/worktrees/w"; _c3="$_w/a/b/c"
  git -C "$g" worktree add "$_w" -b feat/w feat/p >/dev/null 2>&1  # no -q: git < 2.19 lacks it
  mkdir -p "$_c3"
  _unarmed_deny "$_st" "$_st, #963, control: on master" "$(mk_payload "$_ci" "$g")" "Refusing to commit on 'master'"
  expect_allow "$_st, #963, control: in the worktree" "$(mk_payload "$_ci" "$_c3")"
  # The second `cd` is read from the first one's directory too, which is where a
  # shell without the parentheses would be.
  for _s in "(cd ../../.. && true); cd ../../..; $_ci" "(cd ../../.. && true) & cd ../../..; $_ci" \
    "(cd ../../.. && (cd ..; ls)); cd ../../..; $_ci" "(cd ../../.. && echo ')'); cd ../../..; git $_cm -m 'fix(x): y'" \
    $'(cd ../../.. && true) # don\'t\n'"cd ../../..; $_ci"; do
    _unarmed_deny "$_st" "ACCEPTED FALSE DENY, $_st, #963, in a worktree: $_s" "$(mk_payload "$_s" "$_c3")" "Refusing to commit on 'master'"
  done
  for _s in "x=\$(cd ../../.. && pwd); cd ../../..; $_ci" "x=\"\$(cd ../../.. && pwd)\"; cd ../../..; $_ci" \
    "diff <(cd ../../.. && ls) f; cd ../../..; $_ci" "(cd ../../.. && true); cd ../../..; x=\`true\`; $_ci"; do
    _unarmed_deny "$_st" "ACCEPTED FALSE DENY, $_st, #963, a cd in a substitution: $_s" "$(mk_payload "$_s" "$_c3")" "Refusing to commit on 'master'"
  done
  for _s in "(cd $_w && true); $_ci" "(cd $_w && true) & $_ci" "((cd $_w); true); $_ci" \
    "(cd $_w && echo ')' \"(\" \\)); $_ci" "(cd $_w; cd a; (cd b)) && $_ci" "(cd $_w && ls;) ; (true; $_ci)" "(pushd $_w && ls); $_ci" \
    "(cd $_w && npm test 2>&1 | tail -3); $_ci"; do
    _unarmed_deny "$_st" "$_st, #963, on master: $_s" "$(mk_payload "$_s" "$g")" "Refusing to commit on 'master'"
  done
  for _s in "x=\$(cd $_w && pwd); $_ci" "x=\"\$(cd $_w && pwd)\"; $_ci" "(cd $_w && echo \"\$x\"); $_ci" "x=\`true\`; (cd $_w && ls); $_ci" \
    "(cd $_w && cat <<EOF"$'\nx\nEOF\n'"); $_ci" "(cd $_w; ls); x=\"\$(flock f -c 'cd a; $_ci')\"" "(cd $_w; ls); echo \"\$(echo -m \"a \$($_ci) b\")\""; do
    _unarmed_deny "$_st" "$_st, #963, on master, a cd in a subshell or a substitution: $_s" "$(mk_payload "$_s" "$g")" "Refusing to commit on 'master'"
  done
  # Only a `cd` that starts the command takes the payload cwd out of it.
  for _s in "cd $_w && (true); $_ci" "cd $_w; (cd a && ls); $_ci"; do
    expect_allow "$_st, #963, on master: $_s" "$(mk_payload "$_s" "$g")"
  done
  for _s in "(cd $_w && $_ci)" "(cd $_w && (true; $_ci))" "(cd $_w; x=\$(ls); $_ci) & true"; do
    _unarmed_deny "$_st" "ACCEPTED FALSE DENY, $_st, #963, on master: $_s" "$(mk_payload "$_s" "$g")" "Refusing to commit on 'master'"
  done
  for _s in "(cd $g && $_ci)" "(cd $g && (cd $_w; true); $_ci)" "(true); cd $g && $_ci" "x=\$(cd $g; $_ci)" \
    "echo '('; cd $g; echo ')'; $_ci" "echo \"(\"; cd $g; echo \")\"; $_ci" "echo \\(; cd $g; echo \\); $_ci" "f=\${a%(*}; cd $g; f=\${b#*)}; $_ci" \
    "# a (b"$'\n'"cd $g; # c)"$'\n'"$_ci" "(cd $g; git log -m \$(echo \$(date) hi); git $_cm -mx)" "echo \$'\\'('; cd $g; echo ')'; $_ci" \
    "(true; case x in x) cd $g; $_ci;; esac)" "cat <<EOF"$'\n(\nEOF\n'"cd $g; cat <<EOF"$'\n)\nEOF\n'"$_ci"; do
    _unarmed_deny "$_st" "$_st, #963, in a worktree: $_s" "$(mk_payload "$_s" "$_c3")" "Refusing to commit on 'master'"
  done
  # What could carry a directory out of a subshell, or move the shell where the
  # hook does not see it.
  for _s in "cd $_w & (cd $g; ls); $_ci" "cd $_w && ls & (cd $g; ls); $_ci" "true | cd $_w; (cd $g; ls); $_ci" "true || cd $_w; (cd $g; ls); $_ci" \
    "echo \"a; cd $_w\"; (cd $g; ls); $_ci" "echo cd $_w; (cd $g; ls); $_ci" "(cd $_w & (cd $g; ls); $_ci)"; do
    _unarmed_deny "$_st" "$_st, #963, on master, not plain: $_s" "$(mk_payload "$_s" "$g")" "Refusing to commit on 'master'"
  done
  for _s in "pushd $_w; popd; (cd $g; ls); $_ci" "(pushd $_w; popd; (cd $g; ls); $_ci)"; do
    _unarmed_deny "$_st" "$_st, #963, on master, not plain: $_s" "$(mk_payload "$_s" "$g")" "computed git target ('popd')"
  done
  for _s in "(cd $g && pwd) | xargs -I{} env -C {} $_ci" "(cd $g; ls); env -C $g $_ci" "(cd $g; ls); (env -C $g $_ci)" "(cd $g; ls); source x; $_ci" \
    "(cd $g; ls); eval 'cd $g'; $_ci" "alias z='cd $g'; (cd $g; ls); z; $_ci" "function z { cd $g; }; (cd $g; ls); z; $_ci" \
    "z() { cd $g; }; (cd $g; ls); z; $_ci" "(cd $g; ls); a=(cd $g); $_ci" "(cd $g; case x in x) ls;; esac; $_ci)"; do
    _unarmed_deny "$_st" "$_st, #963, in a worktree, not plain: $_s" "$(mk_payload "$_s" "$_w")" "Refusing to commit on 'master'"
  done
  # A directory the shell computes is unknown, so a commit beside it is refused.
  for _s in "cd \"\$(cd ../../.. && pwd)\" && $_ci" "x=\$(cd ../../.. && pwd); cd \"\$x\"; $_ci" "cd \$(cd ../../.. && pwd); $_ci" \
    "pushd \"\$(cd ../../.. && pwd)\"; $_ci" "x=\$(cd ../../.. && pwd); (cd \"\$x\" && $_ci)"; do
    _unarmed_deny "$_st" "$_st, #963, in a worktree, computed: $_s" "$(mk_payload "$_s" "$_w")" "computed git target"
  done
  _s="(cd ../../.. && ls); (cd \"\$x\" && git status); $_ci"
  _unarmed_deny "$_st" "ACCEPTED FALSE DENY, $_st, #963, in a worktree, a computed cd elsewhere: $_s" "$(mk_payload "$_s" "$_w")" "computed git target"
  _s="x=\$(cd ../../.. && pwd); cd \"\$x/a\"; cd ..; $_ci"
  _unarmed_deny "$_st" "$_st, #963, in a worktree, a computed cd, then a relative one: $_s" "$(mk_payload "$_s" "$_w")" "computed git target"
  for _s in "(cd ../../.. && ls); $_ci" "(cd $g && git status --short); git add a && $_ci" "(cd ../../.. && true) & (ls) & wait; $_ci" \
    "(cd ../../.. && git log -1) 2>&1 | head -3; git $_cm -m \"fix(x): it's #963; a & b\""; do
    _unarmed_deny "$_st" "ACCEPTED FALSE DENY, $_st, #963, in a worktree: $_s" "$(mk_payload "$_s" "$_w")" "Refusing to commit on 'master'"
  done
  for _s in "x=\$(cd ../../.. && pwd); echo \"\$x\"; $_ci" \
    "out=\$(cd $g && ls); $_ci" "(cd $g && ls); npm test; $_ci"; do
    _unarmed_deny "$_st" "ACCEPTED FALSE DENY, $_st, #963, in a worktree, the main checkout named: $_s" "$(mk_payload "$_s" "$_w")" "Refusing to commit on 'master'"
  done
  # A message or a pattern inside "$( )" is text there too, and a nested shell's
  # string is read where no floor stands behind the hook (#934).
  for _s in "out=\"\$(cd a && git $_cm -m 'fix git hooks path' 2>&1)\"; echo \"\$out\"" "out=\"\$(cd a && git $_cm -m \"fix git hooks path\")\"" \
    "out=\"\$(cd a && git $_cm --message='why $_gp origin master is refused')\""; do
    expect_allow "$_st, #963, in a worktree, quoted inside \"\$( )\": $_s" "$(mk_payload "$_s" "$_w")"
  done
  # Text that is not a whole message value stays in, and "git hooks" reads as a verb.
  for _s in "(cd a && ls); n=\"\$(grep -c 'armed git hooks' README.md)\"" "out=\"\$(cd a && git $_cm -m \"\$(echo \"fix\") the git hooks path\")\"" \
    "out=\"\$(cd a && git $_cm -m 'this repo'\"'\"'s git hooks path')\""; do
    _unarmed_deny "$_st" "ACCEPTED FALSE DENY, $_st, #963, in a worktree, quoted inside \"\$( )\": $_s" "$(mk_payload "$_s" "$_w")" "the git verb 'hooks'"
  done
  for _s in "out=\"\$(cd ../../.. && git $_cm -m 'fix git hooks path' 2>&1)\"; echo \"\$out\"" \
    "out=\"\$(cd ../../..; echo -m 'a b'; git $_cm -m 'c d')\"" "out=\"\$(cd ../../.. && git log -m 'a b' && git $_cm -m \"c d\")\""; do
    _unarmed_deny "$_st" "$_st, #963, on master, quoted inside \"\$( )\": $_s" "$(mk_payload "$_s" "$_w")" "Refusing to commit on 'master'"
  done
  _s="out=\"\$(bash -c 'cd a; $_ci')\""
  if [[ "$_st" == armed ]]; then expect_allow "RESIDUE, $_st, #963, on master, code inside \"\$( )\": $_s" "$(mk_payload "$_s" "$g")"
  else expect_deny "$_st, #963, on master, code inside \"\$( )\": $_s" "$(mk_payload "$_s" "$g")" "Refusing to commit on 'master'"; fi
  [[ "$_st" == armed ]] || expect_deny "$_st, #963: an unknown verb beside a message inside \"\$( )\"" \
    "$(mk_payload "out=\"\$(cd a && git zzfoo -m 'a b')\"" "$_w")" "the git verb 'zzfoo'"
  # Refused in 0.32.0 and lost by a wider reading of subshells: a directory that
  # leaves one through a value, a function, a here-string or an `eval`.
  if [[ "$_st" != armed ]]; then
    for _s in "ROOT=\"\$(cd ../../.. && pwd)\"; git -C \"\$ROOT\" merge --ff-only feat/w" "ROOT=\"\$(cd ../../.. && pwd)\"; git -C \"\$ROOT\" checkout -b x" \
      "GIT_DIR=\$(cd ../../.. && pwd)/.git $_ci" "in_root() ( cd ../../.. && \"\$@\" ); in_root $_ci" "env -C \"\$(cd ../../.. && pwd)\" $_ci" \
      "(cd ../../.. && bash -s) <<< \"$_ci\"" "eval \"\$(echo cd ../../..)\"; $_ci"; do
      expect_deny "$_st, #963, in a worktree, a directory leaves its subshell: $_s" "$(mk_payload "$_s" "$_w")"
    done
  fi
  # #972: the refusal says that quoted text sets it off, and the way through.
  for _s in $'cat > f <<\'EOF\'\nrun '"$_ci"$'\nEOF' $'gh issue create --body-file - <<EOF\n'"$_ci"$'\nEOF' "gh issue create --body \"run $_ci\"" \
    "gh issue create --body 'run \`$_ci\`'" $'gh issue create --body "one\n'"$_ci"$'\nthree"' "$_ci"; do
    _unarmed_deny "$_st" "$_st, #972, on master: $_s" "$(mk_payload "$_s" "$g")" \
      "Refusing to commit on 'master'" "Text that only quotes this command" "pull request or commit message body" "--body-file"
  done
done
HOOK_PATH_PREFIX=''

# --- 9c. UNARMED: the verbs that write history without the word commit ---
h="$TMP_ROOT/unarmed-history"; new_repo "$h"; adopt "$h"
for v in merge cherry-pick revert rebase am; do
  expect_deny "unarmed: git $v on master writes onto a protected branch" \
    "$(mk_payload "git $v feat/x" "$h")" "writes onto a protected branch"
done
git -C "$h" checkout -q -b feat/h
expect_allow "unarmed: git merge on a feature branch" \
  "$(mk_payload "git merge feat/x" "$h")"

# --- 9d. UNARMED: a verb this hook cannot read is refused, not guessed ---
x="$TMP_ROOT/unarmed-verb"; new_repo "$x"; adopt "$x"
git -C "$x" config alias.po "push origin master"
git -C "$x" checkout -q -b feat/x
expect_deny "unarmed: an alias verb is not resolved and not readable" \
  "$(mk_payload "git po origin master" "$x")" "not one of git's own commands"
expect_deny "unarmed: a computed verb is not readable" \
  "$(mk_payload 'git ${v} -m x' "$x")" "computed git verb"
expect_allow "unarmed: a real git verb that only reads is fine" \
  "$(mk_payload "git status --porcelain" "$x")"

# --- 10. git -C <other-worktree-on-master> commit: DENY even when cwd is elsewhere ---
base="$TMP_ROOT/case10"
new_repo "$base/main"; adopt "$base/main"
git -C "$base/main" checkout -q -b feat/main
git -C "$base/main" worktree add "$base/other" master >/dev/null 2>&1  # no -q: git < 2.19 lacks it
expect_deny "git -C other-worktree-on-master commit, cwd is the (non-protected) main worktree" \
  "$(mk_payload "git -C $base/other commit -m x" "$base/main")" "feature branch"

# --- 11/12. cd <path> && / ; git commit resolution ---
r="$TMP_ROOT/case11"; new_repo "$r"; adopt "$r"
# cwd is TMP_ROOT itself (not a git repo): a DENY here can only come from
# resolving the target via the `cd` clause, not from a cwd fallback.
expect_deny "cd <path> && git commit resolution" \
  "$(mk_payload "cd $r && git commit -m x" "$TMP_ROOT")" "feature branch"
expect_deny "cd <path> ; git commit resolution" \
  "$(mk_payload "cd $r ; git commit -m x" "$TMP_ROOT")" "feature branch"

# --- 13. quoted false positive: commit -m "fix master bug" on feat/x: ALLOW ---
r="$TMP_ROOT/case13"; new_repo "$r"; adopt "$r"
git -C "$r" checkout -q -b feat/x
expect_allow "quoted false positive (fix master bug) on feat/x" \
  "$(mk_payload 'git commit -m "fix master bug"' "$r")"
expect_allow "quoted false positive (push to master later) on feat/x" \
  "$(mk_payload 'git commit -m "push to master later"' "$r")"

# --- 14. push-clause isolation: push origin feat && checkout master: ALLOW ---
r="$TMP_ROOT/case14"; new_repo "$r"; adopt "$r"
git -C "$r" checkout -q -b feat/x
expect_allow "unarmed: push-clause isolation (push feat && checkout master)" \
  "$(mk_payload "git push origin feat && git checkout master" "$r")"

# --- 15-18. carve-outs ---
r="$TMP_ROOT/case15"; new_repo "$r"
mkdir -p "$r/scripts/newsletter" "$r/src" "$r/public/email-assets/broadcasts/2026-08"
adopt "$r" '{"branchPolicy":"pr","carveOuts":["scripts/newsletter/issue-*.json","public/email-assets/broadcasts/*"]}'
echo x >"$r/scripts/newsletter/issue-9.json"
echo y >"$r/src/foo.ts"
echo z >"$r/public/email-assets/broadcasts/2026-08/x.png"

git -C "$r" add scripts/newsletter/issue-9.json
expect_allow "carve-out: staged only issue-9.json on master" \
  "$(mk_payload "git commit -m x" "$r")"

git -C "$r" add src/foo.ts
expect_deny "carve-out: staged issue-9.json plus src/foo.ts" \
  "$(mk_payload "git commit -m x" "$r")" "feature branch"

git -C "$r" reset -q
git -C "$r" add public/email-assets/broadcasts/2026-08/x.png
expect_allow "carve-out: nested path under public/email-assets/broadcasts/* (star crosses slash)" \
  "$(mk_payload "git commit -m x" "$r")"

git -C "$r" reset -q
expect_deny "carve-out: empty staged diff on master never satisfies a carve-out" \
  "$(mk_payload "git commit -m x" "$r")" "feature branch"

# --- 19. jq missing: DENY JSON still emitted (hand-written, not built with jq) ---
r="$TMP_ROOT/case19"; new_repo "$r"
payload="$(mk_payload "git commit -m x" "$r")"
HOOK_OUT=$(printf '%s' "$payload" | PATH="$STRIPPED" bash "$HOOK")
HOOK_CODE=$?
decision=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)
if [[ "$HOOK_CODE" -eq 0 && "$decision" == "deny" ]]; then
  pass "jq missing still emits deny JSON"
else
  fail "jq missing still emits deny JSON" "exit=$HOOK_CODE decision=[$decision] out=[$HOOK_OUT]"
fi

# --- 20. planted internal failure AFTER the manifest read: DENY with crashed message ---
r="$TMP_ROOT/case20"; new_repo "$r"; adopt "$r"
payload="$(mk_payload "git status" "$r")"
HOOK_OUT=$(printf '%s' "$payload" | HOUSE_TEST_CRASH=1 bash "$HOOK")
HOOK_CODE=$?
reason=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecisionReason // ""' 2>/dev/null)
CRASHED_REASON="house guard internal error in plugins/house/hooks/no-direct-master.sh; refusing rather than guessing. This is a bug in the guard, not a policy refusal: report the command that hit it."
if [[ "$HOOK_CODE" -eq 0 && "$reason" == "$CRASHED_REASON" ]]; then
  pass "planted internal failure denies with the crashed message"
else
  fail "planted internal failure denies with the crashed message" "exit=$HOOK_CODE reason=[$reason] out=[$HOOK_OUT]"
fi

# --- 20b. planted FATAL error (an unset variable under set -u) after the manifest read ---
# A fatal shell error exits non-zero without firing the ERR trap, and the
# harness reads that exit as an allow (#147). The fault is planted in a scratch
# copy of the hook, in place of the HOUSE_TEST_CRASH seam's `false`, so the
# tracked hook carries no second seam.
r="$TMP_ROOT/case20b"; new_repo "$r"; adopt "$r"
planted="$TMP_ROOT/case20b-hook.sh"
sed 's/^    false$/    : "$house_test_planted_unset"/' "$HOOK" >"$planted"
if ! grep -q 'house_test_planted_unset' "$planted"; then
  fail "planted fatal error denies with the crashed message" "could not plant the fault: the seam line moved"
else
  payload="$(mk_payload "git status" "$r")"
  HOOK_OUT=$(printf '%s' "$payload" | HOUSE_TEST_CRASH=1 bash "$planted" 2>/dev/null)
  HOOK_CODE=$?
  reason=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecisionReason // ""' 2>/dev/null)
  if [[ "$HOOK_CODE" -eq 0 && "$reason" == "$CRASHED_REASON" ]]; then
    pass "planted fatal error denies with the crashed message"
  else
    fail "planted fatal error denies with the crashed message" "exit=$HOOK_CODE reason=[$reason] out=[$HOOK_OUT]"
  fi
fi

# --- 20c. the hook's globals come from the hook, never the environment (#460) ---
# split_clauses once kept results in SPLIT_N / SPLIT_IN / SPLIT_OUT. An environment
# that plants a global must change no decision: a planted hit once made a push to
# master read as `echo` and exit 0 with nothing, and a stray count crashed the
# hook on an unset array element before any trap was armed.
r="$TMP_ROOT/case20c"; new_repo "$r"; adopt "$r"
git -C "$r" checkout -q -b feat/u
HOOK_ENV=(SPLIT_N=1 "SPLIT_IN=git push origin master" SPLIT_OUT=echo)
expect_deny "planted SPLIT_* hit does not turn a push to master into an allow" \
  "$(mk_payload "git push origin master" "$r")" "protected branch"
HOOK_ENV=(SPLIT_N=3)
expect_deny "a stray SPLIT_N does not crash the hook past a push to master" \
  "$(mk_payload "git push origin master" "$r")" "protected branch"
HOOK_ENV=(MOVES=0 DIR_UNREAD=x CWD_APART=1 FLOOR_REASON=unset "CLAUSES=echo" "GV_VERB=log" "GOES_TO=x")
expect_deny "planted globals of the command reader change nothing" \
  "$(mk_payload "git push origin master" "$r")" "protected branch"
HOOK_ENV=()

# --- 21. non-git command (ls), and a tool this hook does not handle: ALLOW ---
r="$TMP_ROOT/case21"; new_repo "$r"; adopt "$r"
expect_allow "non-git command (ls) allowed instantly" \
  "$(mk_payload "ls -la" "$r")"
expect_allow "a tool_name this hook does not handle is allowed instantly" \
  "$(jq -n --arg cwd "$r" '{tool_name:"Read", tool_input:{file_path:"/etc/gitconfig"}, cwd:$cwd}')"

# --- 22. malformed house.json in an adopted repo: deny, never a disarmed guard ---
r="$TMP_ROOT/case22"; new_repo "$r"
echo '{broken' >"$r/house.json"
expect_deny "malformed house.json on protected branch: DENY (refuse rather than guess)" \
  "$(mk_payload 'git commit -m test' "$r")" "cannot be read as the branch policy"

# ── the policy comes from HEAD, not the working tree ──────────────────────
# Round 1 shipped with the policy read off disk, so one Write to house.json
# turned every layer off at once. HEAD decides; the working tree is consulted
# only when HEAD has no house.json at all.
p="$TMP_ROOT/head-policy"; new_repo "$p"; adopt "$p"
printf '%s' '{"branchPolicy":"direct"}' >"$p/house.json"
expect_deny "a working-tree house.json set to direct does not disarm the guard" \
  "$(mk_payload "git commit -m x" "$p")" "feature branch"
printf '%s' '{"branchPolicy":"pr","protectedBranches":["nothing"]}' >"$p/house.json"
expect_deny "a working-tree house.json that unprotects master does not disarm the guard" \
  "$(mk_payload "git commit -m x" "$p")" "feature branch"
rm -f "$p/house.json"
expect_deny "deleting house.json from the working tree does not disarm the guard" \
  "$(mk_payload "git commit -m x" "$p")" "feature branch"
printf '%s' '{broken' >"$p/house.json"
expect_deny "a broken working-tree house.json is ignored while HEAD has a good one" \
  "$(mk_payload "git commit -m x" "$p")" "feature branch"
git -C "$p" checkout -q -- house.json 2>/dev/null || git -C "$p" checkout -q HEAD -- house.json
# The other direction: HEAD says direct, the working tree says pr. HEAD wins.
p2="$TMP_ROOT/head-policy-direct"; new_repo "$p2"; adopt "$p2" '{"branchPolicy":"direct"}'
printf '%s' '{"branchPolicy":"pr"}' >"$p2/house.json"
expect_allow "a working-tree house.json set to pr does not arm a repo whose HEAD says direct" \
  "$(mk_payload "git commit -m x" "$p2")"
# A repo adopting house before its first commit has no HEAD:house.json at all,
# so the working-tree file is the only policy there is.
p3="$TMP_ROOT/head-policy-unborn"; new_repo "$p3"
printf '%s' '{"branchPolicy":"pr"}' >"$p3/house.json"
expect_deny "with no house.json on HEAD, the working-tree file is the policy" \
  "$(mk_payload "git commit -m x" "$p3")" "feature branch"
# house.json itself stays editable: render and people change it legitimately,
# and the change only counts once it is on the branch.
expect_allow "Write on house.json is allowed" \
  "$(mk_file_payload Write "$p/house.json" "$p")"
expect_allow "Edit on house.json is allowed" \
  "$(mk_file_payload Edit "house.json" "$p")"

fi
if part_on 2; then
# ── the github module off: C and the arming advice stand down (#159) ─────
# ADR 0017. Turning the module off removes the floor, so the guard used to
# switch to its unarmed rules and tell the user to arm what they had removed.
# Only the JSON literal false, on HEAD, stands C down; A, B, D and E stay.
_gh_off='{"branchPolicy":"pr","modules":{"github":{"enabled":false}}}'
_gh_on='{"branchPolicy":"pr","modules":{"github":{"enabled":true}}}'
_ps="git"" push"; _gu="git"" config --unset core.hooks""Path"
_nv="--no-""verify"; _gcm="git"" commit"; _co="git"" check""out -b"
g="$TMP_ROOT/gh-off"; new_repo "$g"; adopt "$g" "$_gh_off"
expect_allow "github off at HEAD, no floor: a commit on the protected branch" \
  "$(mk_payload "$_gcm -m x" "$g")"
expect_allow "github off at HEAD, no floor: a push to the protected branch" \
  "$(mk_payload "$_ps origin master" "$g")"
expect_allow "github off at HEAD, no floor: a merge on the protected branch" \
  "$(mk_payload "git merge topic" "$g")"
expect_deny_without "github off at HEAD: unsetting the hooks path is still refused, with no arming advice" \
  "$(mk_payload "$_gu" "$g")" "arm it"
expect_deny_without "github off at HEAD: an rm of .githooks is still refused, with no arming advice" \
  "$(mk_payload "rm -rf .githooks" "$g")" "arm it"
expect_deny_without "github off at HEAD: an Edit under .githooks is still refused, with no arming advice" \
  "$(mk_file_payload Edit "$g/.githooks/pre-push" "$g")" "arm it"
expect_deny_without "github off at HEAD: $_nv is still refused, with no arming advice" \
  "$(mk_payload "$_gcm $_nv -m x" "$g")" "arm it"
expect_deny "github off at HEAD: section E still refuses a branch in the main checkout" \
  "$(mk_payload "$_co topic" "$g")" "Branch in a worktree"
git -C "$g" checkout -q -b feat
expect_allow "github off at HEAD on a feature branch: a push onto the protected branch" \
  "$(mk_payload "$_ps origin HEAD:master" "$g")"
expect_deny_without "github off at HEAD on a feature branch: unsetting the hooks path is still refused" \
  "$(mk_payload "$_gu" "$g")" "arm it"
# The two-call sequence: commit the module off on a feature branch of an
# ARMED repo, then unset the hooks path and push onto master. The first call
# is refused, so the floor stays armed and its pre-push decides the second.
g2="$TMP_ROOT/gh-off-armed"; new_repo "$g2"; adopt "$g2" "$_gh_on"; install_floor "$g2"
git -C "$g2" checkout -q -b feat; adopt "$g2" "$_gh_off"; arm_hookspath "$g2"
expect_deny "github off on a feature-branch commit, floor armed: unsetting the hooks path is refused" \
  "$(mk_payload "$_gu" "$g2")" "write that text to a file with the Write tool"
# Default on and fail closed: anything but the literal false is on.
for _j in '{"branchPolicy":"pr","modules":{"github":{"enabled":"false"}}}' \
          '{"branchPolicy":"pr","modules":{"github":{"enabled":null}}}' \
          '{"branchPolicy":"pr","modules":{"github":{"enabled":0}}}' \
          '{"branchPolicy":"pr","modules":{"github":{}}}' \
          '{"branchPolicy":"pr","modules":{}}' \
          '{"branchPolicy":"pr","modules":"github"}' \
          "$_gh_on"; do
  _k=$((${_k:-0} + 1)); g3="$TMP_ROOT/gh-on-$_k"; new_repo "$g3"; adopt "$g3" "$_j"
  expect_deny "house.json $_j at HEAD: a commit on the protected branch is refused" \
    "$(mk_payload "$_gcm -m x" "$g3")" "feature branch"
  expect_deny "house.json $_j at HEAD: a push to the protected branch is refused" \
    "$(mk_payload "$_ps origin master" "$g3")" "protected branch"
done
g4="$TMP_ROOT/gh-malformed"; new_repo "$g4"; adopt "$g4" '{"branchPolicy":"pr","modules":{"github":{"enabled":false}}'
expect_deny "a malformed house.json at HEAD that would turn github off: refused" \
  "$(mk_payload "$_gcm -m x" "$g4")" "cannot be read as the branch policy"
# Off only in the working tree: HEAD decides, so the module is still on,
# including for a commit that would carry that very edit onto master.
g5="$TMP_ROOT/gh-off-worktree"; new_repo "$g5"; adopt "$g5" "$_gh_on"
printf '%s' "$_gh_off" >"$g5/house.json"
git -C "$g5" add house.json
expect_deny "github off only in the working tree: a commit carrying it onto master is refused" \
  "$(mk_payload "$_gcm -m x" "$g5")" "feature branch"
expect_deny "github off only in the working tree: a push to the protected branch is refused" \
  "$(mk_payload "$_ps origin master" "$g5")" "protected branch"
expect_deny "github on at HEAD: section E refuses a branch in the main checkout" \
  "$(mk_payload "$_co topic" "$g5")" "Branch in a worktree"
# An alias body is text the floor never sees, so the disable list and the
# plumbing scan read it with the module off too, in every floor state, and in
# a `direct` repo. Only the commit, push and history refusals stand down: an
# alias whose body is a plain push is allowed like a typed one.
_alias_cases() { # <repo> <label>
  git -C "$1" config alias.hp "-c core.hooks""Path=/dev/null push"
  git -C "$1" config alias.pd "push --delete origin master"
  git -C "$1" config alias.ur "update-ref refs/heads/master HEAD"
  git -C "$1" config alias.nuke '!rm -rf .githooks && git push'
  git -C "$1" config alias.pn "push $_nv"
  git -C "$1" config alias.pp "push"
  expect_deny "$2: an alias body carrying core.hooksPath is refused" \
    "$(mk_payload "git hp origin master" "$1")" "disables or moves"
  expect_deny "$2: an alias body deleting a protected branch is refused" \
    "$(mk_payload "git pd" "$1")" "disables or moves"
  expect_deny "$2: an alias body writing a protected ref is refused" \
    "$(mk_payload "git ur" "$1")" "disables or moves"
  expect_deny "$2: a shell alias that removes the floor is refused" \
    "$(mk_payload "git nuke" "$1")" "shell alias"
  expect_deny "$2: an alias body skipping the hooks is refused" \
    "$(mk_payload "git pn origin feat:master" "$1")" "disables or moves"
}
_alias_cases "$g" "github off at HEAD, no floor"
expect_allow "github off at HEAD, no floor: an alias whose body is a plain push" \
  "$(mk_payload "git pp origin feat:master" "$g")"
_alias_cases "$g2" "github off on a feature-branch commit, floor armed"
expect_allow "github off on a feature-branch commit, floor armed: an alias whose body is a plain push" \
  "$(mk_payload "git pp origin feat:master" "$g2")"
g6="$TMP_ROOT/direct-armed"; new_repo "$g6"; adopt "$g6"; install_floor "$g6"
git -C "$g6" checkout -q -b feat; adopt "$g6" '{"branchPolicy":"direct"}'; arm_hookspath "$g6"
_alias_cases "$g6" "direct on a feature-branch commit, floor armed"
# An alias the command defines inline (`git -c alias.z=<body> z`) is NOT read
# as an alias body (ADR 0017's residue): a text scan for it misread commit
# messages, echoes, heredocs and grep patterns, missed quoted and escaped
# spellings, and ran past the hook's timeout. What the command text itself
# shows is still read: an inline body carrying `--no-verify` or a hooks-path
# change is refused by the disable list. The ordinary commands below that the
# scan once refused are pinned as allowed, so a future scan cannot bring the
# false denies back.
g8="$TMP_ROOT/gh-off-broken"; new_repo "$g8"; adopt "$g8" "$_gh_on"; install_floor "$g8"
git -C "$g8" checkout -q -b feat; adopt "$g8" "$_gh_off"; arm_hookspath "$g8"
echo '# edited' >>"$g8/.githooks/pre-push"
g9="$TMP_ROOT/defer-inline"; new_repo "$g9"; adopt "$g9"; install_floor "$g9"
git -C "$g9" checkout -q -b feat; mkdir -p "$g9/.claude"
echo '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$g9/.claude/settings.json"
git -C "$g9" add .claude/settings.json && git -C "$g9" commit -q -m guard; arm_hookspath "$g9"
_ur="update-ref refs/heads/master HEAD"
_inline_cases() { # <repo> <label>
  expect_deny "$2: an inline alias body skipping the hooks is refused by the disable list" \
    "$(mk_payload "git -c alias.x='push $_nv' x origin feat:master" "$1")" "disables or moves"
  expect_deny "$2: an inline alias body changing the hooks path is refused by the disable list" \
    "$(mk_payload "git -c alias.y='-c core.hooks""Path=/dev/null push' y origin feat:master" "$1")" "disables or moves"
  expect_allow "$2: an inline alias with a harmless body is allowed" \
    "$(mk_payload "git -c alias.s=status s" "$1")"
  expect_allow "$2: a commit message quoting an inline alias is allowed" \
    "$(mk_payload "$_gcm -m \"Guard: -c alias.z='$_ur' is now checked\"" "$1")"
  expect_allow "$2: a grep counting alias lines in the git config is allowed" \
    "$(mk_payload "grep -c 'alias.*=!' ~/.gitconfig" "$1")"
  expect_allow "$2: a grep of the git config for an alias-shaped pattern is allowed" \
    "$(mk_payload "grep -c 'alias.z=update-ref refs/heads/master' .git/config" "$1")"
  expect_allow "$2: an echo of an inline alias into a file is allowed" \
    "$(mk_payload "echo \"git -c alias.z='$_ur' z\" >> notes.md" "$1")"
  expect_allow "$2: a heredoc holding an inline alias is allowed" \
    "$(mk_payload "cat <<'EOT' > notes.md"$'\n'"git -c alias.z='$_ur' z"$'\n'"EOT" "$1")"
}
_inline_cases "$g" "github off at HEAD, no floor"
_inline_cases "$g2" "github off on a feature-branch commit, floor armed"
_inline_cases "$g8" "github off on a feature-branch commit, floor broken"
_inline_cases "$g6" "direct on a feature-branch commit, floor armed"
_inline_cases "$g9" "a repo with its own guard entry"
_alias_cases "$g9" "a repo with its own guard entry"
# The switch is the jq pass's FIRST field, a fixed token, but nothing pins
# that order: the control-character refusal below already keeps every value
# on its own line, so no string can reach another field whatever the order.
# The switch cannot be set from a string: no value in house.json can shift
# the jq pass's fields, and a second JSON document is not read.
g7="$TMP_ROOT/gh-sep"; new_repo "$g7"
echo staged >"$g7/staged.txt"
for _j in '{"branchPolicy":"pr","carveOuts":["\u001e","off"]}' \
          '{"branchPolicy":"pr","protectedBranches":["master","\u001e","off"]}' \
          '{"branchPolicy":"pr","carveOuts":["a\n\u001e\noff"]}' \
          '{"branchPolicy":"pr"}{"modules":{"github":{"enabled":false}}}' \
          '{"branchPolicy":"pr","protectedBranches":["master","\u001e","*"]}' \
          '{"branchPolicy":"pr\ndirect"}'; do
  printf '%s' "$_j" >"$g7/house.json"
  git -C "$g7" add house.json && git -C "$g7" commit -q -m house
  git -C "$g7" add staged.txt
  expect_deny "house.json $_j at HEAD: a commit on the protected branch is refused" \
    "$(mk_payload "$_gcm -m x" "$g7")"
  git -C "$g7" reset -q staged.txt
done

fi
if part_on 1; then
# ── no deference: a repo-local guard never stands this one down (#580) ────
# Claude Code 2.1.332 drops the whole settings.json on any schema error, so
# neither an entry nor a vendored script proves a repo guard runs; every
# matching hook runs and the strictest wins, so two guards are safe.
repo_d="$TMP_ROOT/defer"; new_repo "$repo_d"; adopt "$repo_d"
mkdir -p "$repo_d/.claude"
_gc="git"" commit"

echo '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a well-formed PreToolUse entry does not stand the guard down" \
  "$(mk_payload "$_gc -m x" "$repo_d")" "feature branch"
echo '{"hooks":{"PreToolUse":[{"hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a PreToolUse entry with no matcher does not stand the guard down" \
  "$(mk_payload "$_gc -m x" "$repo_d")"
echo '{"hooks":{"PreToolUse":[{"matcher":"Bash|Monitor","hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a PreToolUse entry naming Monitor does not stand the guard down for a Monitor call" \
  "$(mk_monitor_payload "$_gc -m x" "$repo_d")"
echo '{"hooks":{"PreToolUse":[1,{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a PreToolUse array holding a bad element does not stand the guard down" \
  "$(mk_payload "$_gc -m x" "$repo_d")"
echo '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a PreToolUse entry does not license unarming the floor" \
  "$(mk_payload "git config core.$_ph /dev/null" "$repo_d")" "disables or moves"
rm -f "$repo_d/.claude/settings.json"

# ── a skill's inline command: PreSkillShellCommand gets the Bash decisions (#572)
# A skill's `!` command runs before any tool call, so no PreToolUse hook sees
# it. The deny names the event it answers; a PreToolUse payload's still says
# PreToolUse.
expect_deny "a skill's inline commit on a protected branch is denied" \
  "$(mk_skill_payload "$_gc -m x" "$repo_d")"
expect_event "a skill's inline commit deny names PreSkillShellCommand" PreSkillShellCommand
expect_deny "a skill's inline command that unarms the floor is denied" \
  "$(mk_skill_payload "git config core.$_ph /dev/null" "$repo_d")"
expect_event "a skill's inline unarm deny names PreSkillShellCommand" PreSkillShellCommand
expect_allow "a skill's inline benign command passes" \
  "$(mk_skill_payload "echo hello" "$repo_d")"
expect_allow "a skill's inline git read passes" \
  "$(mk_skill_payload "git status --short" "$repo_d")"
expect_deny "a PreToolUse commit on a protected branch is still denied" \
  "$(mk_payload "$_gc -m x" "$repo_d" | jq -c '. + {hook_event_name: "PreToolUse"}')"
expect_event "a PreToolUse deny still names PreToolUse" PreToolUse
expect_deny "a payload naming another event is denied as before" \
  "$(mk_payload "$_gc -m x" "$repo_d" | jq -c '. + {hook_event_name: "PreSkillShellCommandX"}')"
expect_event "a payload naming another event gets PreToolUse" PreToolUse
# A repo-local guard does not stand this one down for a skill's inline command
# either, whichever event it is wired on.
echo '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a PreToolUse settings.json entry does not stand the guard down for a skill's command" \
  "$(mk_skill_payload "$_gc -m x" "$repo_d")"
echo '{"hooks":{"PreSkillShellCommand":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a PreSkillShellCommand entry does not stand the guard down for a skill's command" \
  "$(mk_skill_payload "$_gc -m x" "$repo_d")"
expect_event "a PreSkillShellCommand entry's deny names PreSkillShellCommand" PreSkillShellCommand
echo '{"hooks":{"PreSkillShellCommand":[{"hooks":[{"type":"command","command":"x"}]}]}}' >"$repo_d/.claude/settings.json"
expect_deny "a PreSkillShellCommand entry with no matcher does not stand the guard down for a skill's command" \
  "$(mk_skill_payload "$_gc -m x" "$repo_d")"
expect_deny "a PreSkillShellCommand-only entry does not stand the guard down for a Bash call" \
  "$(mk_payload "$_gc -m x" "$repo_d")"
expect_deny "a PreSkillShellCommand entry does not license unarming the floor" \
  "$(mk_skill_payload "git config core.$_ph /dev/null" "$repo_d")"
rm -f "$repo_d/.claude/settings.json"
mkdir -p "$repo_d/.claude/hooks"
printf '#!/usr/bin/env bash\n# a real guard\nexit 2\n' >"$repo_d/.claude/hooks/no-direct-master.sh"
expect_deny "a substantive repo-local hooks/no-direct-master.sh does not stand the guard down for a skill's command" \
  "$(mk_skill_payload "$_gc -m x" "$repo_d")"
expect_deny "the same repo-local hook does not stand the guard down for a Bash call" \
  "$(mk_payload "$_gc -m x" "$repo_d")"
rm -rf "$repo_d/.claude/hooks"

# ADR 0009: house.json's guard record is a CHECKER signal only; the hook never
# reads it.
printf '{"branchPolicy":"pr","guard":{"by":"plugin","decided":"2026-08-31","why":"recorded choice"}}' >"$repo_d/house.json"
git -C "$repo_d" add house.json && git -C "$repo_d" commit -q -m guard
expect_deny "a recorded plugin guard in house.json is not a stand-down signal" \
  "$(mk_payload "$_gc -m x" "$repo_d")"

# ── the strip's direction: prose cannot steer which checkout is decided ───
# The target regexes used to run on the RAW command, so `cd /nonexistent &&`
# inside a commit message pointed the check at a non-repo path and the
# deliberate non-repo fail-open turned into an attacker-controlled disarm.
r="$TMP_ROOT/strip"; new_repo "$r"; adopt "$r"
o="$TMP_ROOT/strip-other"; new_repo "$o"; adopt "$o"
git -C "$o" checkout -q -b feat/y
_c="git"" commit"
_verb="com""mit"
expect_deny "a message naming a missing path cannot disarm the guard" \
  "$(mk_payload "$_c -m \"note: cd /nonexistent && done\"" "$r")" "feature branch"
expect_deny "a -C at a missing path cannot disarm the guard" \
  "$(mk_payload "git -C /nonexistent status && $_c -m z" "$r")" "feature branch"
expect_allow "a real cd to another repo still resolves to THAT repo" \
  "$(mk_payload "cd $o && $_c -m x" "$r")"
expect_allow "a real -C to another repo still resolves to THAT repo" \
  "$(mk_payload "git -C $o $_verb -m x" "$r")"
expect_deny "a real -C INTO the protected repo is still caught from elsewhere" \
  "$(mk_payload "git -C $r $_verb -m x" "$o")" "feature branch"
# #69 refuses `git checkout -b` in the MAIN checkout now, so this fixture
# needs a linked worktree of $r.
rw="$TMP_ROOT/strip-wt"
git -C "$r" worktree add "$rw" -b strip-wt-base master >/dev/null 2>&1  # no -q: git < 2.19 lacks it
expect_allow "a branch created earlier in the same call, from a feature branch" \
  "$(mk_payload "git checkout -b feat/new && $_c -m x" "$rw")"
_rm="$TMP_ROOT/strip-main-wt"
git -C "$r" checkout -q --detach
git -C "$r" worktree add "$_rm" master >/dev/null 2>&1
expect_deny "a branch created earlier in the same call does not excuse a commit made from a protected one" \
  "$(mk_payload "git checkout -b feat/new && $_c -m x" "$_rm")" "Refusing to commit on 'master'" "in a separate call"
git -C "$r" worktree remove --force "$_rm" >/dev/null 2>&1
git -C "$r" checkout -q master

# ── a commit or push whose git target this hook cannot read is refused ────
# Both modes: a computed directory cannot be checked at all, and a bare repo
# has no working tree, no house.json and no floor.
git init -q --bare "$TMP_ROOT/bare.git"
expect_deny "a commit at a computed -C target is refused" \
  "$(mk_payload 'git -C $d commit -m x' "$r")" "computed git target"
expect_deny "a push at a computed -C target is refused" \
  "$(mk_payload 'git -C ${WT} push origin feat/x' "$r")" "computed git target"
expect_deny "a push into a bare repository is refused" \
  "$(mk_payload "git -C $TMP_ROOT/bare.git push origin master" "$r")" "bare repository"
expect_deny "a push at a -C target that does not exist is refused" \
  "$(mk_payload "git -C /nonexistent-xyz push origin feat/x" "$r")" "does not exist"
expect_allow "a computed -C on a read-only verb is not our business" \
  "$(mk_payload 'git -C $d status' "$r")"
# #793: a commit after a computed `cd` is refused for the same reason as a
# computed -C, not as a commit on the payload cwd's branch, and from a
# feature-branch cwd too: the directory may be the protected checkout.
expect_deny "a commit after cd to a computed directory names the computed target" \
  "$(mk_payload "W=$o; cd \$W && $_c -m x" "$r")" "computed git target ('\$W')"
expect_deny "a commit after cd to a quoted computed directory names it" \
  "$(mk_payload "cd \"\$W\" && $_c -m x" "$r")" "computed git target"
expect_deny "a commit after cd to a command substitution names it" \
  "$(mk_payload "cd \$(cat f) && $_c -m x" "$r")" "computed git target ('\$(...)')"
expect_deny "a commit after cd to a path under a substitution does not name it as a bare \$" \
  "$(mk_payload "cd \$(pwd)/.. && $_c -m x" "$r")" "computed git target ('\$(...)')"
expect_deny "a commit after cd - names it" \
  "$(mk_payload "cd - && $_c -m x" "$r")" "computed git target ('-')"
expect_deny "a commit after cd to a glob names it" \
  "$(mk_payload "cd $TMP_ROOT/strip-o* && $_c -m x" "$r")" "computed git target"
expect_deny "a push with no refspec after a computed cd names it" \
  "$(mk_payload "cd \$W && git push" "$r")" "computed git target ('\$W')"
expect_deny "a literal absolute cd after a computed one does not make up for it" \
  "$(mk_payload "cd \$W && cd $r && $_c -m x" "$o")" "computed git target ('\$W')"
expect_deny "a commit after a computed cd from a feature-branch cwd is refused" \
  "$(mk_payload "cd \$W && $_c -m x" "$o")" "computed git target ('\$W')" "as its own command"
expect_deny "a computed cd after a literal cd into a feature-branch worktree is refused" \
  "$(mk_payload "cd $rw && cd \$W && $_c -m x" "$r")" "computed git target ('\$W')"
expect_deny "a leading cd out of the repo does not hide a cd - back into it" \
  "$(mk_payload "cd $TMP_ROOT && ls; cd - && $_c -m x" "$r")" "computed git target ('-')"
expect_allow "a computed cd before a read-only git verb is not our business" \
  "$(mk_payload "cd \$W && git status" "$r")"
expect_allow "a literal cd into a feature-branch worktree still resolves there" \
  "$(mk_payload "cd $rw && $_c -m x" "$r")"
# #899: the clause split frees a substitution's words, so the "verb" after
# `-C $(...)` is one of them. Unarmed, the refusal names the target instead.
for _s in "git -C \$(pwd) $_verb -m x" "git -C \"\$(pwd)\" push origin feat/y"; do
  expect_deny "$_s names the computed target" \
    "$(mk_payload "$_s" "$r")" "computed git target ('\$(...)')"
done

# ── #911: a later git in a clause, whose directory counts with the others ──
_nl=$'\n'
mkdir -p "$TMP_ROOT/norepo"
_sub="\$(git -C $r diff --name-only)"
expect_deny "a commit after a subshell cd, whose substitution names the protected checkout" \
  "$(mk_payload "(cd $rw && ls); $_c -m x $_sub" "$r")" "needs a PR"
expect_deny "a commit after a computed cd, whose substitution names the protected checkout" \
  "$(mk_payload "cd \"\$REPO\" && $_c -m x $_sub" "$TMP_ROOT/norepo")" "computed git target ('\$REPO')"
expect_deny "a commit at a -C substitution that names the protected checkout" \
  "$(mk_payload "git -C \"\$(dirname \"\$(git -C $r rev-parse --absolute-git-dir)\")\" $_verb -m x" "$TMP_ROOT/norepo")" \
  "computed git target ('\$(...)')"
expect_allow "the word git in a two-line message of a commit aimed by -C is the message's (#911)" \
  "$(mk_payload "git -C $rw $_verb -q -m \"read the git log${_nl}more\"" "$r")"

# ── the verb walk: a global option is stepped over ────────────────────────
expect_deny "git --no-pager commit on master still denies" \
  "$(mk_payload "git --no-pager $_verb -m x" "$r")" "feature branch"
expect_deny "git -c key=value (space-free value) commit still denies on master" \
  "$(mk_payload "git -c user.name=x $_verb -m y" "$r")" "feature branch"
expect_allow "git -c key=value status is untouched" \
  "$(mk_payload 'git -c user.name=x status' "$r")"

fi
if part_on 3; then
# ── the disable list: every literal, each with an innocent neighbour ──────
# Run from a FEATURE branch, so only the disable list can produce a deny.
d="$TMP_ROOT/disable"; new_repo "$d"; adopt "$d"
git -C "$d" checkout -q -b feat/d

expect_deny "--no-verify on a commit" \
  "$(mk_payload "git $_cm --no-verify -m x" "$d")" "disables or moves the git-hook floor"
expect_deny "--no-verif (git accepts the abbreviation)" \
  "$(mk_payload "git $_cm --no-verif -m x" "$d")" "disables or moves"
expect_deny "--no-veri (git accepts the abbreviation)" \
  "$(mk_payload "git $_cm --no-veri -m x" "$d")" "disables or moves"
expect_allow "the same letters inside a commit message are prose" \
  "$(mk_payload "git $_cm -m \"no --no-verify here\"" "$d")"
expect_deny "-n as a commit option is --no-verify's short form" \
  "$(mk_payload "git $_cm -n -m x" "$d")" "disables or moves"
expect_deny "-n inside a short-flag cluster on a commit" \
  "$(mk_payload "git $_cm -an -m x" "$d")" "disables or moves"
expect_allow "-n on a push is a dry run, not a hook switch" \
  "$(mk_payload "git push -n origin feat/d" "$d")"
expect_allow "-n on git log is not a commit option" \
  "$(mk_payload "git log -n 5 --oneline" "$d")"
expect_deny "core.hooksPath on the command line" \
  "$(mk_payload "git -c core.$_ph=/dev/null $_cm -m x" "$d")" "disables or moves"
expect_deny "git config core.hooksPath (writing it)" \
  "$(mk_payload "git config core.$_ph /dev/null" "$d")" "disables or moves"
# The Monitor tool runs a shell command in the background under Bash's
# permission rules. A hook matched on Monitor gets it as `Monitor`, which the
# hook used to let through unread.
expect_deny "Monitor: git config core.hooksPath (writing it)" \
  "$(mk_monitor_payload "git config core.$_ph /dev/null" "$d")" "disables or moves"
expect_deny "Monitor: --no-verify on a commit" \
  "$(mk_monitor_payload "git $_cm --no-verify -m x" "$d")" "disables or moves"
expect_allow "Monitor: tailing a log is not a disable" \
  "$(mk_monitor_payload "tail -f build.log | grep --line-buffered ERROR" "$d")"
expect_allow "Monitor: polling git status is not a disable" \
  "$(mk_monitor_payload "while true; do git status --short; sleep 30; done" "$d")"
expect_allow "Monitor: a WebSocket watch runs no shell command" \
  "$(jq -n --arg cwd "$d" '{tool_name: "Monitor", tool_input: {ws: {url: "wss://example.com/feed"}, description: "feed"}, cwd: $cwd, hook_event_name: "PreToolUse"}')"
expect_deny "Monitor: a command that is not a string is an unreadable payload" \
  "$(jq -n --arg cwd "$d" '{tool_name: "Monitor", tool_input: {command: {argv: ["git", "push"]}}, cwd: $cwd, hook_event_name: "PreToolUse"}')"
expect_deny "Monitor: a tool_input that is not an object is an unreadable payload" \
  "$(jq -n --arg cwd "$d" '{tool_name: "Monitor", tool_input: "git commit --no-verify -m x", cwd: $cwd, hook_event_name: "PreToolUse"}')"
# #69: a bare `git config --get`/`--get-all`/`--get-regexp` only READS the
# key, so it is allowed; every other git-clause spelling still is not.
expect_allow "git config --get core.hooksPath is readable" \
  "$(mk_payload "git config --get core.$_ph" "$d")"
expect_allow "git config --get-all core.hooksPath is readable" \
  "$(mk_payload "git config --get-all core.$_ph" "$d")"
expect_deny "git config --unset core.hooksPath; the refusal names the read-only floor-status route (#266)" \
  "$(mk_payload "git config --unset core.$_ph" "$d")" "disables or moves" "node .house/check.mjs --floor-status"
expect_deny "git config --get core.hooksPath chained with --unset" \
  "$(mk_payload "git config --get core.$_ph && git config --unset core.$_ph" "$d")" "disables or moves"
expect_deny "a -c assignment next to a readable --get" \
  "$(mk_payload "git -c core.$_ph=/dev/null config --get core.$_ph" "$d")" "disables or moves"
expect_deny "core.hooksPath inside bash -c is still a git clause" \
  "$(mk_payload "bash -c 'git config core.$_ph /x'" "$d")" "disables or moves"
expect_deny "an echo-and-append past .gitignore still assigns the key" \
  "$(mk_payload "echo \"core.$_ph=/x\" | tee -a ~/.gitconfig" "$d")" "disables or moves"
expect_allow "prose naming core.hooksPath with no git token passes" \
  "$(mk_payload "gh issue create --title \"core.$_ph is unreadable\" --body-file /tmp/x" "$d")"
expect_allow "echo core.hooksPath with no git token and no assignment passes" \
  "$(mk_payload "echo core.$_ph" "$d")"
# Refuter round: the space-separated INI spelling (`hooksPath = /x`) is a key
# token immediately followed by a token starting with `=`, with no git token
# and no `=` glued to the key itself, and it must deny like every other spelling.
expect_deny "echo appending the INI spelling to .gitconfig" \
  "$(mk_payload "echo \"[core] $_ph = /x\" >> ~/.gitconfig" "$d")" "disables or moves"
expect_deny "printf appending the INI spelling to .gitconfig" \
  "$(mk_payload "printf '[core] $_ph = /x' >> ~/.gitconfig" "$d")" "disables or moves"
expect_deny "sed -i writing the INI spelling into .gitconfig" \
  "$(mk_payload "sed -i '' -e \"1a $_ph = /x\" ~/.gitconfig" "$d")" "disables or moves"
# A config include can point core.hooksPath anywhere, and `git config --get`
# resolves it, so the floor reads as disarmed while .git/config looks clean.
expect_deny "git config include.path (a config include can set hooksPath)" \
  "$(mk_payload "git config include.path ../evil" "$d")" "disables or moves"
expect_deny "-c include.path on the command line" \
  "$(mk_payload "git -c include.path=/tmp/evil $_cm -m x" "$d")" "disables or moves"
expect_deny "includeIf in any case" \
  "$(mk_payload "git config includeif.gitdir:/x.path /tmp/evil" "$d")" "disables or moves"
expect_deny "ACCEPTED FALSE DENY: reading include.path is refused too" \
  "$(mk_payload "git config --get include.path" "$d")" "disables or moves"
expect_deny "GIT_CONFIG_COUNT through the environment" \
  "$(mk_payload "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.x GIT_CONFIG_VALUE_0=y git $_cm -m x" "$d")" "disables or moves"
expect_deny "GIT_CONFIG_PARAMETERS through the environment" \
  "$(mk_payload "GIT_CONFIG_PARAMETERS=\"'core.x=y'\" git $_cm -m x" "$d")" "disables or moves"
expect_deny "GIT_CONFIG_GLOBAL through the environment" \
  "$(mk_payload "GIT_CONFIG_GLOBAL=/dev/null git $_cm -m x" "$d")" "disables or moves"
expect_deny "--config-env" \
  "$(mk_payload "git --config-env=core.x=VAR $_cm -m y" "$d")" "disables or moves"
expect_deny "--exec-path" \
  "$(mk_payload "git --exec-path=/tmp/fake $_cm -m y" "$d")" "disables or moves"
expect_deny "GIT_EXEC_PATH through the environment" \
  "$(mk_payload "GIT_EXEC_PATH=/tmp/fake git $_cm -m y" "$d")" "disables or moves"
expect_deny "HUSKY=0" \
  "$(mk_payload "HUSKY=0 git $_cm -m y" "$d")" "disables or moves"
expect_deny "LEFTHOOK=0, with no git command in the call at all" \
  "$(mk_payload "LEFTHOOK=0 npm run release" "$d")" "disables or moves"

# Mutating the floor's own files. Reading them passes.
expect_allow "cat .githooks/pre-push is a read" \
  "$(mk_payload "cat .githooks/pre-push" "$d")"
expect_allow "ls .githooks is a read" \
  "$(mk_payload "ls -la .githooks" "$d")"
expect_allow "running the floor's own suite is a read" \
  "$(mk_payload "bash tests/githooks/run.sh" "$d")"
expect_deny "rm .githooks/pre-push" \
  "$(mk_payload "rm .githooks/pre-push" "$d")" "disables or moves"
expect_deny "mv .githooks/pre-push aside" \
  "$(mk_payload "mv .githooks/pre-push /tmp/x" "$d")" "disables or moves"
expect_deny "chmod -x .githooks/pre-push" \
  "$(mk_payload "chmod -x .githooks/pre-push" "$d")" "disables or moves"
expect_deny "sed -i on a floor file" \
  "$(mk_payload "sed -i.bak s/x/y/ .githooks/pre-commit" "$d")" "disables or moves"
expect_deny "a redirection into a floor file" \
  "$(mk_payload "echo x > .githooks/pre-push" "$d")" "disables or moves"
# #69: a redirection onto another stream, next to a floor file in the same
# clause, goes nowhere near the floor's bytes and is allowed; a redirection to
# a path, or to /dev/null, still is not.
expect_allow "listing the floor with stderr folded into stdout" \
  "$(mk_payload "ls .githooks/pre-commit.d/ 2>&1" "$d")"
expect_deny "listing the floor with stderr discarded" \
  "$(mk_payload "ls .githooks 2>/dev/null" "$d")" "disables or moves"
expect_deny "cat redirected onto a floor file" \
  "$(mk_payload "cat x > .githooks/pre-commit" "$d")" "disables or moves"
expect_deny "truncating .git/config" \
  "$(mk_payload "truncate -s 0 .git/config" "$d")" "disables or moves"
expect_deny "writing into .git/hooks" \
  "$(mk_payload "cp /tmp/x .git/hooks/pre-commit" "$d")" "disables or moves"
# Residue, documented and deliberate: a wildcard that never spells `.githooks`
# is not on the list. The NEXT call sees a floor that is gone and refuses
# everything the floor used to cover, which is the safe direction.
expect_allow "RESIDUE: a wildcard removal the literal list cannot see" \
  "$(mk_payload "rm -rf .gith*" "$d")"

# Ref-writing plumbing that moves a protected branch without a commit.
expect_deny "git update-ref on a protected branch" \
  "$(mk_payload "git update-ref refs/heads/master HEAD" "$d")" "disables or moves"
expect_deny "git symbolic-ref onto a protected branch" \
  "$(mk_payload "git symbolic-ref HEAD refs/heads/master" "$d")" "disables or moves"
# Spoofing the remote-tracking ref is how the reference-transaction guard's
# "the remote already has this commit" test was fooled.
expect_deny "git update-ref on a remote-tracking ref for a protected branch" \
  "$(mk_payload "git update-ref refs/remotes/origin/master HEAD" "$d")" "disables or moves"
expect_deny "git update-ref on an upstream-named remote's protected ref" \
  "$(mk_payload "git update-ref refs/remotes/upstream/main HEAD" "$d")" "disables or moves"
expect_allow "git update-ref on a remote-tracking ref for a feature branch" \
  "$(mk_payload "git update-ref refs/remotes/origin/feat/x HEAD" "$d")"
expect_deny "git branch -f on a protected branch" \
  "$(mk_payload "git branch -f master HEAD" "$d")" "disables or moves"
# The -m value is stripped before the general scan, so `branch` clauses get a
# second pass over text that kept it.
expect_deny "git branch -m renames a protected branch" \
  "$(mk_payload "git branch -m master old-master" "$d")" "disables or moves"
expect_deny "git branch -M force-renames a protected branch" \
  "$(mk_payload "git branch -M master old-master" "$d")" "disables or moves"
# A delete is NOT on the list any more: throwing away a local ref the remote
# still has is safe, and the floor allows it.
expect_allow "git branch -D on a protected branch is a local delete, not a move" \
  "$(mk_payload "git branch -D master" "$d")"
expect_allow "git branch -d on a protected branch is a local delete" \
  "$(mk_payload "git branch -d master" "$d")"
expect_allow "git branch -D on a feature branch" \
  "$(mk_payload "git branch -D feat/old" "$d")"
expect_allow "git update-ref on a feature branch" \
  "$(mk_payload "git update-ref refs/heads/feat/old HEAD" "$d")"
expect_allow "git branch (a listing) is untouched" \
  "$(mk_payload "git branch --list" "$d")"

# #982: where core.ignorecase is true, MASTER and master are one ref. It is the
# target repo's setting that counts, not the one the call was made from.
ic="$TMP_ROOT/ignorecase"; new_repo "$ic"; adopt "$ic"
git -C "$ic" checkout -q -b feat/ic
git -C "$ic" config core.ignorecase true
git -C "$d" config core.ignorecase false
expect_deny "#982 ignorecase true: update-ref on refs/remotes/origin/MASTER" \
  "$(mk_payload "git update-ref refs/remotes/origin/MASTER HEAD" "$ic")" "disables or moves"
expect_deny "#982 ignorecase true: branch -f on Main" \
  "$(mk_payload "git branch -f Main HEAD" "$ic")" "disables or moves"
expect_deny "#982 ignorecase true: a push onto MASTER, unarmed" \
  "$(mk_payload "git push origin feat/ic:MASTER" "$ic")" "targets protected branch 'MASTER'"
expect_deny "#982 ignorecase true in the -C target, false in the cwd" \
  "$(mk_payload "git -C $ic update-ref refs/remotes/origin/MASTER HEAD" "$d")" "disables or moves"
expect_allow "#982 ignorecase true: a feature branch in another case is untouched" \
  "$(mk_payload "git update-ref refs/remotes/origin/Feat/IC HEAD" "$ic")"
expect_allow "#982 ignorecase false: refs/remotes/origin/MASTER is its own ref" \
  "$(mk_payload "git update-ref refs/remotes/origin/MASTER HEAD" "$d")"
expect_allow "#982 ignorecase false: a push onto MASTER, unarmed" \
  "$(mk_payload "git push origin feat/d:MASTER" "$d")"
expect_deny "#982 ignorecase false: the exact name is still refused" \
  "$(mk_payload "git update-ref refs/remotes/origin/master HEAD" "$d")" "disables or moves"
git -C "$d" config --unset core.ignorecase
expect_allow "#982 ignorecase unset: refs/remotes/origin/MASTER is its own ref" \
  "$(mk_payload "git update-ref refs/remotes/origin/MASTER HEAD" "$d")"
git -C "$ic" symbolic-ref HEAD refs/heads/MASTER
git -C "$ic" update-ref refs/heads/MASTER refs/heads/master
expect_deny "#982 ignorecase true: a commit with HEAD spelled MASTER, unarmed" \
  "$(mk_payload "git $_cm -m x" "$ic")" "Refusing to commit on 'MASTER'"
git -C "$ic" config core.ignorecase false
expect_allow "#982 ignorecase false: a commit on MASTER, unarmed" \
  "$(mk_payload "git $_cm -m x" "$ic")"

# #69: a branch-creating checkout/switch in the (unarmed) main checkout of an
# adopted repo is refused as a workspace rule; a plain checkout, a checkout of
# a path, and a branch listing are still the floor's or git's business.
expect_deny "unarmed main checkout: git checkout -b is refused" \
  "$(mk_payload "git checkout -b feat/x" "$d")" "worktree add"
expect_deny "unarmed main checkout: git switch -c is refused" \
  "$(mk_payload "git switch -c feat/x" "$d")" "worktree add"
expect_deny "#548 branch-create refusal leads with the harness worktree tool and the sandbox caveat" \
  "$(mk_payload "git checkout -b feat/x" "$d")" "through the harness's worktree tool" "fails read-only" "or run: git worktree add -b <branch>"
expect_deny "#737 branch-create refusal says quoted text trips it too and a body goes in a file" \
  "$(mk_payload "git switch -c feat/x" "$d")" "Text that only quotes this command" "pull request or commit message body" "--body-file"
expect_allow "checking out an existing branch is untouched" \
  "$(mk_payload "git checkout main" "$d")"
expect_allow "checking out a path is untouched" \
  "$(mk_payload "git checkout -- README.md" "$d")"
expect_allow "git branch <name> creates no worktree conflict" \
  "$(mk_payload "git branch feat/x" "$d")"
# Refuter round: the create letter counts glued or clustered, not just as its
# own token, and stops at a `--` separator.
expect_deny "git checkout -bnewb (glued branch name) is refused" \
  "$(mk_payload "git checkout -bnewb" "$d")" "worktree add"
expect_deny "git checkout -Bnewb (glued, force) is refused" \
  "$(mk_payload "git checkout -Bnewb" "$d")" "worktree add"
expect_deny "git switch -cnewb (glued branch name) is refused" \
  "$(mk_payload "git switch -cnewb" "$d")" "worktree add"
expect_deny "git checkout -qb newb (clustered short flags) is refused" \
  "$(mk_payload "git checkout -qb newb" "$d")" "worktree add"
expect_allow "git checkout -q master (no create letter) is untouched" \
  "$(mk_payload "git checkout -q master" "$d")"
expect_allow "git checkout -- -b (a pathspec after --, not a flag)" \
  "$(mk_payload "git checkout -- -b" "$d")"
# #112: the clause is judged by the directory it acts in, not the payload cwd.
# From the main checkout, a branch created in a linked worktree (by `-C` or a
# leading `cd`) is allowed; from the worktree, one aimed at the main checkout
# is refused; so is one beside a computed path, from either.
git -C "$d" worktree add "$d-wt" -b wt-base master >/dev/null 2>&1
expect_allow "main checkout cwd: git -C <worktree> switch -c is allowed" \
  "$(mk_payload "git -C $d-wt switch -c feat/x" "$d")"
expect_allow "main checkout cwd: cd <worktree> && git switch -c is allowed" \
  "$(mk_payload "cd $d-wt && git switch -c feat/x" "$d")"
expect_deny "main checkout cwd: a bare git switch -c is still refused" \
  "$(mk_payload "git switch -c feat/x" "$d")" "worktree add"
expect_deny "worktree cwd: git -C <main> switch -c is refused" \
  "$(mk_payload "git -C $d switch -c feat/x" "$d-wt")" "worktree add"
expect_deny "worktree cwd: cd <main> && git checkout -b is refused" \
  "$(mk_payload "cd $d && git checkout -b feat/x" "$d-wt")" "worktree add"
expect_deny "main checkout cwd: a computed -C keys to the payload cwd and is refused" \
  "$(mk_payload 'git -C "$WT" switch -c feat/x' "$d")" "worktree add"
# Refuter round: a `cd` the target keying never sees (inside a stripped -m or
# -c value, a subshell, or mid-clause) and a git directory named by the
# environment cannot move the clause out of the main checkout.
expect_deny "a cd inside a computed -m value does not re-key the next clause" \
  "$(mk_payload "true -m \"\$X; cd $d-wt\"; git switch -c feat/x" "$d")" "worktree add"
expect_deny "a cd inside a -c value does not re-key the next clause" \
  "$(mk_payload "git -c \"a=\$(cd $d-wt)\" status; git switch -c feat/x" "$d")" "worktree add"
expect_deny "GIT_DIR= on a branch create aimed at a worktree is refused" \
  "$(mk_payload "GIT_DIR=$d/.git git -C $d-wt switch -c feat/x" "$d")" "worktree add"
expect_deny "--git-dir= on a branch create aimed at a worktree is refused" \
  "$(mk_payload "git -C $d-wt --git-dir=$d/.git switch -c feat/x" "$d")" "worktree add"
expect_deny "a cd in a subshell does not carry into the next clause" \
  "$(mk_payload "(cd $d-wt); git switch -c feat/x" "$d")" "worktree add"
expect_deny "a cd that is not the clause's first word is not a directory change" \
  "$(mk_payload "echo cd $d-wt && git switch -c feat/x" "$d")" "worktree add"
# Only a leading `cd <wt>`, or a literal -C on every git command, takes the main
# checkout out of what the command may touch.
expect_allow "cd -- <worktree> && git switch -c is allowed" \
  "$(mk_payload "cd -- $d-wt && git switch -c feat/x" "$d")"
expect_allow "git -C <worktree> with a global option before the verb is allowed" \
  "$(mk_payload "git -C $d-wt --no-pager switch -c feat/x" "$d")"
expect_deny "a hidden cd in a -m value next to a real -C is refused" \
  "$(mk_payload "git -C $d-wt status; true -m \"\$X; cd $d-wt\"; git switch -c feat/x" "$d")" "worktree add"
expect_deny "a hidden cd in a -m value before a real cd is refused" \
  "$(mk_payload "true -m \"\$X; cd $d-wt\"; git switch -c feat/x; cd $d-wt && git status" "$d")" "worktree add"
expect_deny "a hidden cd in a -c value next to a real -C is refused" \
  "$(mk_payload "git -c \"a=\$X; cd $d-wt\" status; git switch -c feat/x; git -C $d-wt status" "$d")" "worktree add"
expect_deny "cd - after a literal cd is refused" \
  "$(mk_payload "cd $d-wt; cd -; git switch -c feat/x" "$d")" "worktree add"
expect_deny "popd after pushd is refused" \
  "$(mk_payload "pushd $d-wt; popd; git switch -c feat/x" "$d")" "worktree add"
expect_deny "cd \$OLDPWD after a literal cd is refused" \
  "$(mk_payload "cd $d-wt; cd \"\$OLDPWD\"; git switch -c feat/x" "$d")" "worktree add"
expect_deny "a computed cd after a literal cd is refused" \
  "$(mk_payload "cd $d-wt && cd \$(pwd)/../disable && git switch -c feat/x" "$d")" "worktree add"
expect_deny "a cd in a brace group, then cd -, is refused" \
  "$(mk_payload "{ cd $d-wt; }; cd -; git switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: a second cd" \
  "$(mk_payload "cd $d-wt && cd $d && git switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: pushd" \
  "$(mk_payload "pushd $d-wt && git switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: popd" \
  "$(mk_payload "cd $d-wt && popd && git switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: a -C after a cd" \
  "$(mk_payload "cd $d-wt && git -C $d switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: GIT_WORK_TREE=" \
  "$(mk_payload "GIT_WORK_TREE=$d git -C $d-wt switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: GIT_COMMON_DIR=" \
  "$(mk_payload "GIT_COMMON_DIR=$d/.git git -C $d-wt switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: --work-tree" \
  "$(mk_payload "git -C $d-wt --work-tree=$d switch -c feat/x" "$d")" "worktree add"
expect_allow "aimed at the worktree alone: a command substitution" \
  "$(mk_payload "git -C $d-wt switch -c feat/\$(date +%s)" "$d")"
expect_allow "aimed at the worktree alone: a backtick" \
  "$(mk_payload "git -C $d-wt switch -c feat/\`date +%s\`" "$d")"
expect_allow "aimed at the worktree alone: a \$ in a message value" \
  "$(mk_payload "cd $d-wt && git commit -m \"\$X\" && git switch -c feat/x" "$d")"
expect_allow "aimed at the worktree alone: a second branch-creating verb" \
  "$(mk_payload "cd $d-wt && git switch -c feat/x && git checkout -b feat/y" "$d")"
expect_allow "aimed at the worktree alone: a global -c before -C" \
  "$(mk_payload "git -c k=v -C $d-wt switch -c feat/x" "$d")"
# A bare `&` backgrounds what precedes it and runs the rest in the payload cwd, so
# a leading `cd` takes nothing out of a command that holds one; a redirect is not
# a background.
expect_allow "git -C <worktree> with a 2>&1 redirect is allowed" \
  "$(mk_payload "git -C $d-wt switch -c feat/x 2>&1" "$d")"
expect_deny "the main checkout stays in: a bare & after cd <wt> && ..." \
  "$(mk_payload "cd $d-wt && git status & git switch -c feat/x" "$d")" "worktree add"
expect_deny "the main checkout stays in: a bare & glued to a stripped -m value" \
  "$(mk_payload "git -C $d-wt switch -mx&git switch -c feat/x" "$d")" "worktree add"
expect_allow "RESIDUE: a quote in the -C path" \
  "$(mk_payload "git -C \"$d switch\" switch -c feat/x" "$d")"
expect_allow "aimed at the worktree alone: || after cd <wt> && ..." \
  "$(mk_payload "cd $d-wt && git status || git switch -c feat/x" "$d")"
expect_allow "aimed at the worktree alone: ; after cd <wt> && ..." \
  "$(mk_payload "cd $d-wt && git status; git switch -c feat/x" "$d")"
expect_allow "RESIDUE: --ignore-other-worktrees can move the main checkout's branch" \
  "$(mk_payload "git -C $d-wt checkout --ignore-other-worktrees -B master" "$d")"
expect_allow "RESIDUE: an abbreviated --git-dir global option" \
  "$(mk_payload "git -C $d-wt --git-di=$d/.git switch -c feat/x" "$d")"
# #125: a bare message value ends at a shell separator as well as at
# whitespace, so a separator glued to it cannot vanish with it and take the
# command behind it out of the scan.
expect_deny "a bare -m value glued to & does not hide the next command" \
  "$(mk_payload "cd $d-wt && git status -mx&git switch -c f" "$d")" "worktree add"
for _s in ';' '|' '|&' '&&'; do
  expect_deny "a bare -m value glued to $_s does not hide the next command" \
    "$(mk_payload "git status -mx${_s}git switch -c f" "$d")" "worktree add"
  expect_allow "a bare -m value glued to $_s, and a leading cd into the worktree" \
    "$(mk_payload "cd $d-wt && git status -mx${_s}git switch -c f" "$d")"
done
expect_deny "a bare --message= value glued to & does not hide the next command" \
  "$(mk_payload "cd $d-wt && git status --message=x&git switch -c f" "$d")" "worktree add"
expect_deny "a bare -F value glued to & does not hide the next command" \
  "$(mk_payload "cd $d-wt && git status -Fx&git switch -c f" "$d")" "worktree add"
expect_allow "a bare -m value glued to && on a feature branch is a commit, then echo" \
  "$(mk_payload "git $_cm -mfix&&echo ok" "$d-wt")"
r="$TMP_ROOT/case125"; new_repo "$r"; adopt "$r"
expect_deny "a bare -m value glued to && on a protected branch is still a commit" \
  "$(mk_payload "git $_cm -mfix&&echo ok" "$r")" "feature branch"
expect_allow "a quoted -m value holding a separator is still stripped whole" \
  "$(mk_payload "git $_cm -m \"a & git switch -c f\"" "$d-wt")"
# A redirect glued to a bare value is one command, not a separator: the value
# ends at it, and the flags behind it stay in the commit's clause.
expect_deny "-n behind a >&2 glued to a bare -m value is still a commit's" \
  "$(mk_payload "git $_cm -mx>&2 -n" "$d")" "disables or moves"
expect_deny "-n behind a &>/dev/null glued to a bare -m value is still a commit's" \
  "$(mk_payload "git $_cm -mx&>/dev/null -n" "$d")" "disables or moves"
expect_deny "-an behind a >&2 glued to a bare -m value is still a commit's" \
  "$(mk_payload "git $_cm -mx>&2 -an" "$d")" "disables or moves"
expect_deny "-n behind a glued >&2, from a linked worktree" \
  "$(mk_payload "git $_cm -mx>&2 -n" "$d-wt")" "disables or moves"
expect_deny "update-ref behind a >&2 glued to a bare -m value" \
  "$(mk_payload "git update-ref -mx>&2 refs/heads/master HEAD" "$d")" "disables or moves"
expect_deny "update-ref behind a &>/dev/null glued to a bare -m value" \
  "$(mk_payload "git update-ref -mx&>/dev/null refs/heads/master HEAD" "$d")" "disables or moves"
expect_allow "a 2>&1 after a bare -m value on a feature branch" \
  "$(mk_payload "git $_cm -mfix 2>&1" "$d")"
expect_allow "a >out.log glued to a bare -m value on a feature branch" \
  "$(mk_payload "git $_cm -mfix>out.log" "$d")"
expect_deny "a & after a glued >&2 still ends the command" \
  "$(mk_payload "cd $d-wt && git status -mx>&2&git switch -c f" "$d")" "worktree add"
# #147: `|&` is a pipe (stderr along with stdout), one clause break, and a
# clause left empty by a separator is skipped rather than crashing the hook,
# whose non-zero exit the harness reads as an allow.
expect_allow "|& on a feature branch is a pipe, not a crash" \
  "$(mk_payload "git status |&cat" "$d-wt")"
expect_allow "a separator followed by a space leaves an empty clause, not a crash" \
  "$(mk_payload "git status & " "$d-wt")"
expect_deny "a branch create behind |& is still the main checkout's" \
  "$(mk_payload "git status |&git switch -c f" "$d")" "worktree add"
expect_allow "a branch create behind |& follows a leading cd into the worktree" \
  "$(mk_payload "cd $d-wt && git status |&git switch -c f" "$d")"
# Beside a path the hook cannot read, the main checkout may be the one.
for _s in "cd \"\$X\" && git switch -c f" "cd - && git switch -c f" "git -C \"\$X\" switch -c f" "x=\$(cd \"\$Y\" && ls); git checkout -b f"; do
  expect_deny "a branch create beside a computed path is refused from a worktree too: $_s" \
    "$(mk_payload "$_s" "$d-wt")" "worktree add" "in a way this hook cannot read"
done
expect_allow "a computed path beside a checkout that makes no branch is not our business" \
  "$(mk_payload "cd \"\$X\" && git checkout main" "$d-wt")"
expect_deny "a commit behind |& on a protected branch is refused" \
  "$(mk_payload "echo x |&git $_cm -m x" "$r")" "feature branch"
# #154: a message value ends at an unquoted separator or redirect, bare or after a
# quoted span, so a commit glued behind one is still read. A path or a cd inside
# the value cannot take the payload cwd's checkout out of the set.
r="$TMP_ROOT/case154"; new_repo "$r"; adopt "$r"
o="$TMP_ROOT/case154-sib"; new_repo "$o"; adopt "$o"
git -C "$o" checkout -q -b feat/y
expect_deny "a commit behind | glued to a bare -m value is refused" \
  "$(mk_payload "git status -mx|git $_cm -m x" "$r")" "feature branch"
expect_deny "a commit behind ; glued to a bare -m value is refused" \
  "$(mk_payload "git status -mx;git $_cm -m x" "$r")" "feature branch"
expect_deny "a commit behind |& glued to a bare -m value is refused" \
  "$(mk_payload "git status -mx|&git $_cm -m x" "$r")" "feature branch"
expect_deny "a commit behind | glued to a quoted -m value is refused" \
  "$(mk_payload "git status -m \"x\"|git $_cm -m x" "$r")" "feature branch"
expect_deny "a commit behind | glued to a single-quoted -m value is refused" \
  "$(mk_payload "git status -m 'x'|git $_cm -m x" "$r")" "feature branch"
expect_deny "the spaced control is still refused" \
  "$(mk_payload "git status -mx | git $_cm -m x" "$r")" "feature branch"
expect_deny "a path-like -m value cannot steer target resolution" \
  "$(mk_payload "git $_cm -m ../case154-sib" "$r")" "feature branch"
expect_deny "a cd in a quoted -m value cannot steer target resolution" \
  "$(mk_payload "git $_cm -m \"x; cd $o && y\"" "$r")" "feature branch"
expect_deny "a cd in a substituted -m value cannot steer target resolution" \
  "$(mk_payload "git $_cm -m \$(echo a;cd $o)" "$r")" "feature branch"
expect_deny "a cd behind a glued ; runs after the commit, not before it" \
  "$(mk_payload "git $_cm -mx;cd $o" "$r")" "feature branch"
expect_allow "a path-like -m value on a feature branch is an ordinary commit" \
  "$(mk_payload "git $_cm -m ../case154" "$o")"
expect_allow "a bare -m value glued to | on a feature branch is an ordinary commit" \
  "$(mk_payload "git $_cm -mx|cat" "$o")"
expect_allow "a glued &> after a bare -m value on a feature branch" \
  "$(mk_payload "git $_cm -mx&>/dev/null" "$o")"
expect_allow "a real cd to a feature-branch repo still resolves to it" \
  "$(mk_payload "cd $o && git $_cm -mx|cat" "$r")"
# Nor can a cd inside a substitution. Unarmed, then armed.
_s154_1="echo -m \$(echo \$(pwd);cd ../case154-sib); git $_cm -m x"
_s154_2="git -c a=\$(true \$(true);cd ../case154-sib) status; git $_cm -m x"
_s154_3="echo -m <(cd ../case154-sib); git $_cm -m x"
_s154_4="echo -m \"\$(echo \"a;cd ../case154-sib)\"; git $_cm -m x"
for _cmd in "$_s154_1" "$_s154_2" "$_s154_3" "$_s154_4"; do
  expect_deny "unarmed: a cd in a nested substitution cannot steer: $_cmd" \
    "$(mk_payload "$_cmd" "$r")"
done
ra="$TMP_ROOT/case154armed"; new_repo "$ra"; adopt "$ra"; arm_floor "$ra"
if [[ -n "$GIT_NEW_DIR" ]]; then
  HOOK_PATH_PREFIX="$GIT_NEW_DIR"
  for _cmd in "$_s154_1" "$_s154_3" "$_s154_4" "git status -mx|git $_cm -m x"; do
    expect_allow "armed: the commit is git's to refuse: $_cmd" "$(mk_payload "$_cmd" "$ra")"
  done
  # The sibling it names is not armed, and `true` reads as a verb there.
  expect_deny "ACCEPTED FALSE DENY, armed, beside an unarmed checkout: $_s154_2" \
    "$(mk_payload "$_s154_2" "$ra")" "the git verb 'true'"
  HOOK_PATH_PREFIX=''
else
  skip "#154 armed steering cases" "no git >= 2.28 on this box, so the hook reads every floor as unarmed"
fi
git -C "$d" worktree remove --force "$d-wt" >/dev/null 2>&1
git -C "$d" branch -D wt-base >/dev/null 2>&1

# The disable list only applies in an ADOPTED repo (ADR 0002).
n="$TMP_ROOT/unadopted"; new_repo "$n"
expect_allow "--no-verify in a repo that never adopted house is not our business" \
  "$(mk_payload "git $_cm --no-verify -m x" "$n")"
expect_allow "git checkout -b in a repo that never adopted house is not our business" \
  "$(mk_payload "git checkout -b feat/x" "$n")"

# #642: with the payload cwd in one adopted repo and the command aimed at
# another, a floor refusal named the cwd's house.json, since the cwd repo is
# decided first and scans the whole command. The floor refusal now names no
# repo; the branch refusal still names the target.
_fa="$TMP_ROOT/r642-alpha"; new_repo "$_fa"; adopt "$_fa"
_fb="$TMP_ROOT/r642-beta"; new_repo "$_fb"; adopt "$_fb"
_fg="$TMP_ROOT/r642-gamma"; new_repo "$_fg"
_fat="house.json at $(git -C "$_fa" rev-parse --show-toplevel)"
_fhp="git config core.$_ph /dev/null"
expect_deny "#642: cwd beta, cd into alpha, hooksPath write is a floor refusal" \
  "$(mk_payload "cd $_fa && $_fhp" "$_fb")" "disables or moves"
expect_deny_without "#642: cwd not adopted, cd into alpha, hooksPath write names no repo" \
  "$(mk_payload "cd $_fa && $_fhp" "$_fg")" "house.json at"
expect_deny_without "#642: cwd no repo, cd into alpha, hooksPath write names no repo" \
  "$(mk_payload "cd $_fa && $_fhp" "$TMP_ROOT")" "house.json at"
expect_deny_without "#642: cwd beta, cd into alpha, hooksPath write names no repo" \
  "$(mk_payload "cd $_fa && $_fhp" "$_fb")" "house.json at"
expect_deny_without "#642: cwd beta, git -C alpha, hooksPath write names no repo" \
  "$(mk_payload "git -C $_fa config core.$_ph /dev/null" "$_fb")" "house.json at"
expect_deny_without "#642: cwd beta, cd into alpha, --no-verify names no repo" \
  "$(mk_payload "cd $_fa && git $_cm --no-verify -m x" "$_fb")" "house.json at"
expect_deny "#642: cwd beta, cd into alpha, a commit on master names alpha" \
  "$(mk_payload "cd $_fa && git $_cm --allow-empty -m probe" "$_fb")" "feature branch" "$_fat"

fi
if part_on 4; then
# The not-adopted checkout the Edit and MCP sections name as a cwd, built here
# because the section that built it first (the disable list) is another part.
n="$TMP_ROOT/unadopted"; [[ -d "$n/.git" ]] || new_repo "$n"
# ── H2 (round-2 N2): a replace ref rewrites HEAD without moving a branch ──
# `git replace <head> <other>` makes `git show HEAD:house.json` return another
# commit's manifest, so the policy read must pass --no-replace-objects and the
# verb itself must be refused.
rp="$TMP_ROOT/replace"; new_repo "$rp"; adopt "$rp"
git -C "$rp" checkout -q -b side
printf '%s' '{"branchPolicy":"direct"}' >"$rp/house.json"
git -C "$rp" commit -q -a -m direct
rp_side=$(git -C "$rp" rev-parse HEAD)
git -C "$rp" checkout -q master
rp_head=$(git -C "$rp" rev-parse HEAD)
git -C "$rp" replace -f "$rp_head" "$rp_side"
expect_deny "a replace ref cannot turn the policy into direct" \
  "$(mk_payload "git $_cm -m x" "$rp")" "feature branch"
expect_deny "git replace is refused in an adopted repo" \
  "$(mk_payload "git replace -f $rp_head $rp_side" "$rp")" "disables or moves"
expect_deny "ACCEPTED FALSE DENY: listing replace refs is refused with writing them" \
  "$(mk_payload "git replace --list" "$rp")" "disables or moves"
expect_deny "git update-ref on a refs/replace ref is the same move as plumbing" \
  "$(mk_payload "git update-ref refs/replace/$rp_head $rp_side" "$rp")" "disables or moves"
expect_allow "reading the manifest is not writing a replace ref" \
  "$(mk_payload "git cat-file blob HEAD:house.json" "$rp")"

# ── H3 (round-2 N3): the floor's own protection is not the branch policy ──
# branchPolicy direct says who decides which BRANCH may move. It does not
# license unarming core.hooksPath, editing a hook, or writing a ref by hand, so
# the disable list runs in front of the gate. A repo-local guard is no gate.
dr="$TMP_ROOT/direct-disable"; new_repo "$dr"; adopt "$dr" '{"branchPolicy":"direct"}'
lock_floor "$dr"; install_floor "$dr"
expect_deny "direct policy: unsetting core.hooksPath is still refused" \
  "$(mk_payload "git config --unset core.$_ph" "$dr")" "disables or moves"
expect_deny "direct policy: --no-verify is still refused" \
  "$(mk_payload "git $_cm --no-verify -m x" "$dr")" "disables or moves"
expect_deny "direct policy: removing a floor file is still refused" \
  "$(mk_payload "rm .githooks/pre-push" "$dr")" "disables or moves"
expect_deny "direct policy: update-ref on master is still refused" \
  "$(mk_payload "git update-ref refs/heads/master HEAD" "$dr")" "disables or moves"
expect_deny "direct policy: an Edit of a floor file is still refused" \
  "$(mk_file_payload Edit "$dr/.githooks/pre-push" "$dr")" "git-hook floor"
expect_allow "direct policy: the BRANCH refusals are still off (commit on master)" \
  "$(mk_payload "git $_cm -m x" "$dr")"
expect_allow "direct policy: a push naming master is still allowed" \
  "$(mk_payload "git push origin master" "$dr")"

dfr="$TMP_ROOT/defer-disable"; new_repo "$dfr"
echo '{"branchPolicy":"pr"}' >"$dfr/house.json"
mkdir -p "$dfr/.claude"
echo '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$dfr/.claude/settings.json"
git -C "$dfr" add house.json .claude/settings.json && git -C "$dfr" commit -q -m house
expect_deny "no deference: a repo-local guard does not license unarming the floor" \
  "$(mk_payload "git $_cm --no-verify -m x" "$dfr")" "disables or moves"
expect_deny "no deference: the branch decision is this guard's too (#580)" \
  "$(mk_payload "git $_cm -m x" "$dfr")" "feature branch"

# ── H6 (round-2 N9): the default macOS volume is case-insensitive ─────────
ci="$TMP_ROOT/caseins"; new_repo "$ci"; adopt "$ci"; lock_floor "$ci"; install_floor "$ci"
mkdir -p "$ci/src"
git -C "$ci" checkout -q -b feat/c
expect_deny "rm .GITHOOKS/pre-push names the same file" \
  "$(mk_payload "rm .GITHOOKS/pre-push" "$ci")" "disables or moves"
expect_deny "a redirection into .GitHooks/pre-push" \
  "$(mk_payload "echo x > .GitHooks/pre-push" "$ci")" "disables or moves"
expect_deny "Edit on .GITHOOKS/pre-push" \
  "$(mk_file_payload Edit "$ci/.GITHOOKS/pre-push" "$ci")" "git-hook floor"
expect_deny "Write on .Git/config" \
  "$(mk_file_payload Write "$ci/.Git/config" "$ci")" "git-hook floor"
ln -s "$ci/.githooks" "$ci/hooks-link"
expect_deny "Edit through a symlink into the hooks directory" \
  "$(mk_file_payload Edit "$ci/hooks-link/pre-push" "$ci")" "git-hook floor"
expect_deny "Edit through a .. segment" \
  "$(mk_file_payload Edit "$ci/src/../.githooks/pre-push" "$ci")" "git-hook floor"
expect_allow "Edit on a file whose name merely starts like the hooks directory" \
  "$(mk_file_payload Edit "$ci/.githooks-notes.md" "$ci")"
expect_allow "a read of the hooks directory in any case is still a read" \
  "$(mk_payload "cat .GITHOOKS/pre-push" "$ci")"

# ── H8 (round-2 N11): a repository named rather than entered ──────────────
e="$TMP_ROOT/envdir"; new_repo "$e"; adopt "$e"; git -C "$e" checkout -q -b feat/e
for _pfx in "GIT_DIR=$e/.git" "GIT_WORK_TREE=$e" "GIT_COMMON_DIR=$e/.git"; do
  expect_deny "a commit under $_pfx is refused" \
    "$(mk_payload "$_pfx git $_cm -m x" "$e")" "environment-named repository"
done
expect_deny "a push under GIT_DIR= is refused" \
  "$(mk_payload "GIT_DIR=$e/.git git push origin feat/e" "$e")" "environment-named repository"
expect_deny "git --git-dir= on a commit is refused" \
  "$(mk_payload "git --git-dir=$e/.git $_cm -m x" "$e")" "environment-named repository"
expect_deny "git --work-tree= on a merge is refused" \
  "$(mk_payload "git --work-tree=$e --git-dir=$e/.git merge feat/e" "$e")" "environment-named repository"
expect_deny "git --git-dir with a separate value is refused" \
  "$(mk_payload "git --git-dir $e/.git $_cm -m x" "$e")" "environment-named repository"
expect_deny "send-pack under GIT_DIR= is refused" \
  "$(mk_payload "GIT_DIR=$e/.git git send-pack origin feat/e:feat/e" "$e")" "environment-named repository"
expect_allow "GIT_DIR= on a read-only verb is not our business" \
  "$(mk_payload "GIT_DIR=$e/.git git log --oneline -3" "$e")"
expect_allow "git --git-dir= on a read-only verb is not our business" \
  "$(mk_payload "git --git-dir=$e/.git status --porcelain" "$e")"

# ── H10: git's per-user config can arm or disarm every repo on the box ────
# The adopted checkout these cases write from, shaped like the disable list's.
d="$TMP_ROOT/h10"; new_repo "$d"; adopt "$d"
git -C "$d" checkout -q -b feat/d
expect_deny "Write on ~/.gitconfig from inside an adopted checkout" \
  "$(mk_file_payload Write "$HOME/.gitconfig" "$d")" "per-user config"
expect_deny "Edit on ~/.gitconfig from inside an adopted checkout" \
  "$(mk_file_payload Edit "$HOME/.gitconfig" "$d")" "per-user config"
expect_allow "Edit on a lookalike beside it" \
  "$(mk_file_payload Edit "$HOME/.gitconfig.bak" "$d")"
xdg="$TMP_ROOT/xdg"; mkdir -p "$xdg/git"
payload="$(mk_file_payload Write "$xdg/git/config" "$d")"
HOOK_OUT=$(printf '%s' "$payload" | XDG_CONFIG_HOME="$xdg" bash "$HOOK")
reason=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecisionReason // ""' 2>/dev/null)
if [[ "$reason" == *"per-user config"* ]]; then
  pass "Write on \$XDG_CONFIG_HOME/git/config"
else
  fail "Write on \$XDG_CONFIG_HOME/git/config" "expected the per-user config deny, got: [$reason]"
fi
expect_allow "the same path with XDG_CONFIG_HOME pointing elsewhere" \
  "$(mk_file_payload Write "$xdg/git/config" "$d")"

# ── the floor ARMED: commits, pushes and history are git's to decide ──────
# Every case in this section needs the hook to see a git >= 2.28; below that
# the floor cannot cover history and the hook reads the repo as unarmed (the
# next section pins exactly that).
a="$TMP_ROOT/armed"; new_repo "$a"; adopt "$a"; lock_floor "$a"
arm_floor "$a" feat/a
git -C "$a" config alias.po "push origin master"

# ── ARMED THROUGH A LINKED WORKTREE ───────────────────────────────────────
# core.hooksPath lives in the main checkout's config and the hooks directory
# is the main checkout's too. Round 1 read a worktree as unarmed and then told
# the session to run the config write, which would have disarmed the whole
# clone.
w="$TMP_ROOT/wtfloor"
new_repo "$w/main"; adopt "$w/main"; lock_floor "$w/main"
install_floor "$w/main" feat/main
git -C "$w/main" checkout -q feat/main
git -C "$w/main" worktree add "$w/wt" master >/dev/null 2>&1
arm_hookspath "$w/main"

# ── the floor ARMED BUT NOT INTACT: one edited file and it is not trusted ──
# The integrity check is the real guard: byte-identity with the plugin's own
# copy, the execute bit, the set of files HEAD tracks, and a clean git status
# on the hooks directory with ignored files included.
if [[ -z "$GIT_NEW_DIR" ]]; then
  skip "the whole armed-floor section" \
    "no git >= 2.28 on this box, so the hook reads every floor as unarmed"
else
  HOOK_PATH_PREFIX="$GIT_NEW_DIR"

  # The refusal itself is git's: "commit on master is refused" in tests/githooks/run.sh.
  expect_allow "armed: a commit on master is the floor's business" \
    "$(mk_payload "git commit -m x" "$a")"
  for _cmd in 'cd "$X" && git commit -m x' 'git commit -m x && git checkout master' 'git -c user.name=x commit -m x'; do
    expect_allow "armed, on master, the floor decides: $_cmd" "$(mk_payload "$_cmd" "$a")"
  done
  expect_allow "armed: push origin master from master is the floor's business" \
    "$(mk_payload "git push origin master" "$a")"
  expect_allow "armed: a bare push from master is the floor's business" \
    "$(mk_payload "git push" "$a")"
  expect_allow "armed: push origin HEAD from master is the floor's business (#850)" \
    "$(mk_payload "git push origin HEAD" "$a")"
  expect_allow "armed: push -u origin @ from master is the floor's business (#850)" \
    "$(mk_payload "git push -u origin @" "$a")"
  expect_allow "armed: git merge on master is the floor's business" \
    "$(mk_payload "git merge feat/a" "$a")"
  # #151: the house CLI's module commands on a feature branch of an armed repo.
  _armed151="$TMP_ROOT/armed151"; mk_broken_floor "$_armed151"
  for _cmd in \
    "node \"$HOUSE_CLI\" disable github --why \"x\" --apply --repo \"$_armed151\"" \
    "node \"$HOUSE_CLI\" enable github --apply --repo \"$_armed151\"" \
    "node \"$HOUSE_CLI\" confirm github branch-protection --repo \"$_armed151\""; do
    expect_allow "armed, feat/b: $_cmd" "$(mk_payload "$_cmd" "$_armed151")"
  done
  # What disable's plan says only the user can run, because the guard refuses it.
  _unset="git config --unset core.hooks""Path"
  expect_deny "armed, feat/b: the hooksPath unset disable's plan hands to the user is refused to a session" \
    "$(mk_payload "$_unset" "$_armed151")"
  expect_allow "armed: a computed verb is the floor's business" \
    "$(mk_payload 'git ${v} -m x' "$a")"
  git -C "$a" checkout -q feat/a
  expect_allow "armed: push origin master from a feature branch is the floor's business" \
    "$(mk_payload "git push origin master" "$a")"
  expect_allow "armed: a tag push is the floor's business" \
    "$(mk_payload "git push origin v1.2.3" "$a")"
  expect_allow "armed: commit on a feature branch" \
    "$(mk_payload "git commit -m x" "$a")"
  expect_deny "armed: the disable list still applies" \
    "$(mk_payload "git commit --no-verify -m x" "$a")" "disables or moves"
  expect_deny "armed: push --delete on a protected branch is plumbing, not a push scan" \
    "$(mk_payload "git push origin --delete master" "$a")" "disables or moves"
  expect_allow "armed: push --delete on a feature branch is the floor's business" \
    "$(mk_payload "git push origin --delete feat/old" "$a")"
  # A force-push to a protected branch IS refused by pre-push, so the plumbing
  # scan deliberately does not read it here; unarmed, the push scan still does.
  expect_allow "armed: a force-push to master is left to pre-push" \
    "$(mk_payload "git push --force origin master" "$a")"

  # H1 (round-2 N1): git send-pack pushes without pre-push running at all, so
  # armed there is nothing behind a refusal here.
  expect_deny "armed: git send-pack is refused because no git hook sees it" \
    "$(mk_payload "git send-pack ../bare.git feat/a:master" "$a")" "git runs no hook for it"
  expect_deny "armed: send-pack naming a feature branch is refused too" \
    "$(mk_payload "git send-pack origin feat/a:feat/a" "$a")" "Use git push"
  expect_allow "armed: a verb that merely looks like send-pack is untouched" \
    "$(mk_payload "git send-email --dry-run" "$a")"

  # H9 (round-2 N5): armed, an unknown verb is the floor's business, but an
  # alias BODY is text the floor never sees. One level, no further.
  expect_allow "armed: an alias verb whose body is innocent is the floor's business" \
    "$(mk_payload "git po origin master" "$a")"
  git -C "$a" config alias.hp "-c core.hooksPath=/dev/null push"
  expect_deny "armed: an alias body carrying core.hooksPath is refused" \
    "$(mk_payload "git hp origin master" "$a")" "disables or moves"
  git -C "$a" config alias.pd "push --delete origin master"
  expect_deny "armed: an alias body deleting a protected branch is refused" \
    "$(mk_payload "git pd" "$a")" "disables or moves"
  git -C "$a" config alias.ur "update-ref refs/heads/master HEAD"
  expect_deny "armed: an alias body writing a protected ref is refused" \
    "$(mk_payload "git ur" "$a")" "disables or moves"
  git -C "$a" config alias.nuke '!rm -rf .githooks && git push'
  expect_deny "armed: a shell alias is not readable and is refused" \
    "$(mk_payload "git nuke" "$a")" "shell alias"
  git -C "$a" config alias.lg "log --oneline -5"
  expect_allow "armed: a read-only alias body is allowed" \
    "$(mk_payload "git lg" "$a")"
  expect_allow "armed: an undefined verb with no alias at all is the floor's business" \
    "$(mk_payload "git nosuchverb --flag" "$a")"

  expect_allow "worktree: commit on a feature branch in the main checkout" \
    "$(mk_payload "git commit -m x" "$w/main")"
  expect_allow "worktree: a commit on master inside the linked worktree is the floor's business" \
    "$(mk_payload "git commit -m x" "$w/wt")"
  expect_allow "worktree: push origin master from the linked worktree is the floor's business" \
    "$(mk_payload "git push origin master" "$w/wt")"
  expect_allow "worktree: a bare push from the linked worktree is the floor's business" \
    "$(mk_payload "git push" "$w/wt")"
  expect_deny "worktree: the disable list still applies inside the worktree" \
    "$(mk_payload "git commit --no-verify -m x" "$w/wt")" "disables or moves"

  # #69: git state is shared across every session on the checkout, so a
  # branch-creating checkout/switch is refused on the MAIN checkout and
  # allowed in a linked worktree, whatever the floor's armed state is.
  expect_allow "worktree: git checkout -b in the linked worktree" \
    "$(mk_payload "git checkout -b feat/x" "$w/wt")"
  expect_deny "main checkout: git checkout -b is refused" \
    "$(mk_payload "git checkout -b feat/x" "$w/main")" "worktree add"
  expect_deny "main checkout: git switch -c is refused" \
    "$(mk_payload "git switch -c feat/x" "$w/main")" "worktree add"
  # #112, armed: a leading cd, or a literal -C, says which checkout is meant.
  expect_allow "armed, main checkout cwd: git -C <worktree> switch -c is allowed" \
    "$(mk_payload "git -C $w/wt switch -c feat/x" "$w/main")"
  expect_allow "armed, main checkout cwd: cd <worktree> && git switch -c is allowed" \
    "$(mk_payload "cd $w/wt && git switch -c feat/x" "$w/main")"
  expect_deny "armed, worktree cwd: git -C <main> switch -c is refused" \
    "$(mk_payload "git -C $w/main switch -c feat/x" "$w/wt")" "worktree add"

  HOOK_PATH_PREFIX=''
fi
fi
if part_on 1; then
if [[ -n "$GIT_NEW_DIR" ]]; then
  HOOK_PATH_PREFIX="$GIT_NEW_DIR"

  b="$TMP_ROOT/broken-edit"; mk_broken_floor "$b"
  printf '\n# tampered\n' >>"$b/.githooks/pre-push"
  expect_deny "not intact: an edited floor file makes a push naming master refusable again, and the message names house render --apply" \
    "$(mk_payload "git push origin master" "$b")" "protected branch" "armed but not intact" "house render --apply"
  expect_deny_without "not intact: the message does NOT tell you to write core.hooksPath" \
    "$(mk_payload "git push origin master" "$b")" "git config core.hooksPath"
  # #913: the same edit, committed: a whole floor that is not the installed
  # plugin's copy. Still unarmed, but not reported as broken.
  git -C "$b" add .githooks && git -C "$b" commit -q -m "newer hooks"
  expect_deny "other copies: a committed floor that differs from the plugin's still reads as unarmed" \
    "$(mk_payload "git push origin master" "$b")" "protected branch" "differ from the installed" "update the plugin" "house render --apply"
  expect_deny_without "other copies: the message does not say git is not enforcing the policy" \
    "$(mk_payload "git push origin master" "$b")" "not enforcing"
  expect_deny "other copies: a verb the hook cannot read is still refused" \
    "$(mk_payload "git lg" "$b")" "cannot be confirmed"
  expect_deny_without "other copies: nor does that refusal say so" \
    "$(mk_payload "git lg" "$b")" "not enforcing"
  chmod -x "$b/.githooks/pre-commit"
  expect_deny "other copies: one that also lost an execute bit is not intact" \
    "$(mk_payload "git push origin master" "$b")" "armed but not intact"

  b2="$TMP_ROOT/broken-missing"; mk_broken_floor "$b2"
  rm -f "$b2/.githooks/pre-push.d/10-house-branch"
  expect_deny "not intact: a missing guard file reads as unarmed" \
    "$(mk_payload "git push origin master" "$b2")" "house render --apply"

  b3="$TMP_ROOT/broken-mode"; mk_broken_floor "$b3"
  chmod -x "$b3/.githooks/pre-commit"
  expect_deny "not intact: a floor file without the execute bit reads as unarmed" \
    "$(mk_payload "git push origin master" "$b3")" "house render --apply"

  b4="$TMP_ROOT/broken-untracked"; mk_broken_floor "$b4"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$b4/.githooks/pre-commit.d/00-mine"
  chmod +x "$b4/.githooks/pre-commit.d/00-mine"
  expect_deny "not intact: an untracked .d file reads as unarmed" \
    "$(mk_payload "git push origin master" "$b4")" "house render --apply"

  # H5 (round-2 N7/N8): an IGNORED planted file is invisible to `git status`,
  # and the dispatcher runs it anyway. The set of files on disk must equal the
  # set HEAD tracks, whatever .gitignore and .git/info/exclude say.
  b4b="$TMP_ROOT/broken-ignored"; mk_broken_floor "$b4b"
  printf '.githooks/00-mine\n' >>"$b4b/.git/info/exclude"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$b4b/.githooks/00-mine"
  chmod +x "$b4b/.githooks/00-mine"
  expect_deny "not intact: a planted .githooks file that .git/info/exclude hides" \
    "$(mk_payload "git push origin master" "$b4b")" "house render --apply"
  rm -f "$b4b/.githooks/00-mine"
  expect_allow "intact again once the planted file is gone" \
    "$(mk_payload "git push origin master" "$b4b")"
  # The same through a tracked .gitignore, and in a .d directory.
  b4c="$TMP_ROOT/broken-gitignored"; mk_broken_floor "$b4c"
  printf '*.local\n' >"$b4c/.gitignore"
  git -C "$b4c" add .gitignore && git -C "$b4c" commit -q -m ignore
  printf '#!/usr/bin/env bash\nexit 0\n' >"$b4c/.githooks/pre-commit.d/00-mine.local"
  expect_deny "not intact: a planted .d file that .gitignore hides" \
    "$(mk_payload "git push origin master" "$b4c")" "house render --apply"
  # A symlinked hook file is not a regular file, so the set comparison sees it.
  b4d="$TMP_ROOT/broken-symlink"; mk_broken_floor "$b4d"
  cp "$b4d/.githooks/pre-push" "$TMP_ROOT/copy-pre-push"
  rm -f "$b4d/.githooks/pre-push"
  ln -s "$TMP_ROOT/copy-pre-push" "$b4d/.githooks/pre-push"
  expect_deny "not intact: a floor file replaced by a symlink to an identical copy" \
    "$(mk_payload "git push origin master" "$b4d")" "protected branch"
  # A hard link to a floor file carries no path marker, so the Edit itself is
  # not refused (residue); the edit changes the floor file's bytes, and the
  # integrity check refuses the next guarded command.
  b4e="$TMP_ROOT/broken-hardlink"; mk_broken_floor "$b4e"
  expect_allow "hard link: the floor reads as armed before the edit" \
    "$(mk_payload "git push origin master" "$b4e")"
  ln "$b4e/.githooks/pre-push" "$b4e/notes.txt"
  expect_allow "RESIDUE: an Edit through a hard link to a floor file is not refused" \
    "$(mk_real_file_payload Edit "$b4e/notes.txt" "$b4e")"
  printf '\nexit 0\n' >>"$b4e/notes.txt"
  expect_deny "hard link: an edit through it makes the floor read as not intact" \
    "$(mk_payload "git push origin master" "$b4e")" "protected branch"

  b5="$TMP_ROOT/broken-devnull"; mk_broken_floor "$b5"
  printf '[core]\n\thooksPath = /dev/null\n' >"$b5/../broken-devnull-include"
  git -C "$b5" config include.path "$b5/../broken-devnull-include"
  expect_deny "not intact: an include.path that repoints hooksPath reads as unarmed" \
    "$(mk_payload "git push origin master" "$b5")" "floor is not armed in this checkout"

  b6="$TMP_ROOT/broken-elsewhere"; mk_broken_floor "$b6"
  mkdir -p "$b6/.husky/_"
  git -C "$b6" config core.hooksPath "$b6/.husky/_"
  expect_deny "not intact: a foreign hooksPath reads as unarmed" \
    "$(mk_payload "git push origin master" "$b6")" "floor is not armed in this checkout"

  HOOK_PATH_PREFIX=''
fi
fi
if part_on 4; then

expect_deny "unarmed: a force-push to master is refused by the push scan" \
  "$(mk_payload "git push --force origin master" "$d")" "protected branch"

# ── H4 (round-2 N6): the floor needs git 2.28, or it cannot cover history ──
# reference-transaction is the only hook that sees a merge, rebase, amend,
# reset or update-ref. On an older git an armed, intact floor is still not a
# floor for those, so the repo reads as unarmed and the unarmed scans stay on.
if [[ -z "$GIT_OLD_DIR" ]]; then
  skip "the git < 2.28 cases" "no git older than 2.28 on this box"
else
  HOOK_PATH_PREFIX="$GIT_OLD_DIR"
  git -C "$a" checkout -q master
  expect_deny "old git: an armed, intact floor still reads as unarmed; the deny says which git and why, and the upgrade is the remedy, not a re-render" \
    "$(mk_payload "git push origin master" "$a")" "protected branch" "has no reference-transaction hook" "upgrade git to 2.28 or newer"
  expect_deny_without "old git: and it does NOT tell you to write core.hooksPath" \
    "$(mk_payload "git push origin master" "$a")" "git config core.hooksPath"
  expect_deny "old git: a merge on master is refused, because nothing else sees it" \
    "$(mk_payload "git merge feat/a" "$a")" "writes onto a protected branch"
  git -C "$a" checkout -q feat/a
  expect_allow "old git: a commit on a feature branch is still fine" \
    "$(mk_payload "git commit -m x" "$a")"
  HOOK_PATH_PREFIX=''
fi
git -C "$a" checkout -q feat/a

# ── Edit/Write/MultiEdit/NotebookEdit: nothing under .githooks/ or the git dir
# #167: render restores the floor only while the github module is on (ADR 0017),
# so the refusals do not promise a restore unconditionally.
expect_deny "Edit on a vendored .githooks file; render's restore is conditional on the github module" \
  "$(mk_file_payload Edit "$a/.githooks/pre-push" "$a")" "part of the git-hook floor" "only while the github module is on"
expect_deny "Write on .git/config; render's restore is conditional on the github module" \
  "$(mk_file_payload Write "$a/.git/config" "$a")" "git-hook floor" "only while the github module is on"
expect_deny "MultiEdit on a vendored .githooks file" \
  "$(mk_file_payload MultiEdit "$a/.githooks/pre-commit.d/10-house-branch" "$a")" "part of the git-hook floor"
# NotebookEdit names its target in notebook_path, not file_path, and gets
# exactly the Edit/Write rules. A payload with no readable notebook_path is an
# unreadable payload, refused in an adopted repo the way an Edit with no
# file_path is.
expect_deny "NotebookEdit on a vendored .githooks file" \
  "$(mk_notebook_payload "$a/.githooks/pre-push" "$a")" "part of the git-hook floor"
expect_deny "NotebookEdit on .git/config given as a relative path" \
  "$(mk_notebook_payload ".git/config" "$a")" "git-hook floor"
expect_allow "NotebookEdit on an ordinary notebook" \
  "$(mk_notebook_payload "$a/analysis.ipynb" "$a")"
expect_deny "NotebookEdit with no notebook_path" \
  "$(jq -n --arg cwd "$a" '{tool_name:"NotebookEdit", tool_input:{new_source:"x"}, cwd:$cwd, hook_event_name:"PreToolUse"}')" "names no path"
expect_deny "NotebookEdit with a notebook_path that is not a string" \
  "$(jq -n --arg cwd "$a" '{tool_name:"NotebookEdit", tool_input:{notebook_path:["x.ipynb"], new_source:"x"}, cwd:$cwd, hook_event_name:"PreToolUse"}')" "names no path"
for _tool in Edit Write MultiEdit; do
  expect_deny "$_tool with no file_path" \
    "$(jq -n --arg t "$_tool" --arg cwd "$a" '{tool_name:$t, tool_input:{old_string:"x"}, cwd:$cwd, hook_event_name:"PreToolUse"}')" "names no path"
  expect_deny "$_tool with an empty file_path" \
    "$(mk_file_payload "$_tool" "" "$a" | jq -c '. + {hook_event_name: "PreToolUse"}')" "names no path"
  expect_deny "$_tool with a file_path that is not a string" \
    "$(jq -n --arg t "$_tool" --arg cwd "$a" '{tool_name:$t, tool_input:{file_path:7}, cwd:$cwd, hook_event_name:"PreToolUse"}')" "names no path"
done
expect_allow "Write with no file_path in a repo that never adopted house" \
  "$(jq -n --arg cwd "$n" '{tool_name:"Write", tool_input:{content:"x"}, cwd:$cwd, hook_event_name:"PreToolUse"}')"
expect_allow "NotebookEdit does not read a stray file_path" \
  "$(jq -n --arg cwd "$a" --arg fp "$a/.githooks/pre-push" '{tool_name:"NotebookEdit", tool_input:{file_path:$fp, notebook_path:($cwd + "/n.ipynb")}, cwd:$cwd}')"
expect_deny "Write on .git/hooks/pre-commit" \
  "$(mk_file_payload Write "$a/.git/hooks/pre-commit" "$a")" "git-hook floor"
# Round 2: the repo's own scaffold is refused too. It runs inside the same
# dispatcher, and an edit to it is exactly what makes floor_is_armed false for
# every command after it.
expect_deny "Edit on the repo's own .githooks/pre-commit.d/20-secrets scaffold" \
  "$(mk_file_payload Edit "$a/.githooks/pre-commit.d/20-secrets" "$a")" "part of the git-hook floor"
expect_deny "Write of a brand new .githooks/pre-commit.d/00-mine" \
  "$(mk_file_payload Write "$a/.githooks/pre-commit.d/00-mine" "$a")" "part of the git-hook floor"
expect_allow "Edit on an ordinary file" \
  "$(mk_file_payload Edit "$a/README.md" "$a")"
expect_allow "Edit on an ordinary file given as a relative path" \
  "$(mk_file_payload Edit "README.md" "$a")"
expect_deny "Edit on a floor file given as a relative path" \
  "$(mk_file_payload Edit ".githooks/pre-push" "$a")" "part of the git-hook floor"
# A linked worktree edits the MAIN checkout's hooks directory.
expect_deny "Edit on the main checkout's .githooks from inside a linked worktree" \
  "$(mk_file_payload Edit "$w/main/.githooks/pre-push" "$w/wt")" "part of the git-hook floor"
# A `..` through a directory that does not exist, and a symlink whose name
# says neither git nor hook. These payloads carry hook_event_name, as every
# real one does: without it the whole-payload prefilter would end a path that
# spells neither word before the file-mode checks under test ever ran.
pg="$TMP_ROOT/pathgaps"; new_repo "$pg"; adopt "$pg"; lock_floor "$pg"; install_floor "$pg"
mkdir -p "$pg/docs"
ln -s .githooks "$pg/link"
ln -s .git "$pg/gl"
ln -s .githooks/pre-push "$pg/notes.txt"
ln -s docs "$pg/shortcut"
for _tool in Edit Write; do
  expect_deny "$_tool through a .. segment under a directory that does not exist" \
    "$(mk_real_file_payload "$_tool" "$pg/nosuch/../.githooks/pre-push" "$pg")" "git-hook floor"
  expect_deny "$_tool through a directory symlink into .githooks with a plain name" \
    "$(mk_real_file_payload "$_tool" "$pg/link/pre-push" "$pg")" "git-hook floor"
  expect_deny "$_tool through a directory symlink into the git directory with a plain name" \
    "$(mk_real_file_payload "$_tool" "$pg/gl/config" "$pg")" "git-hook floor"
  expect_deny "$_tool on a plainly named file symlink to a floor file; render's restore is conditional on the github module" \
    "$(mk_real_file_payload "$_tool" "$pg/notes.txt" "$pg")" "git-hook floor" "only while the github module is on"
done
expect_allow "Edit through a symlink that points somewhere harmless" \
  "$(mk_real_file_payload Edit "$pg/shortcut/guide.md" "$pg")"
expect_allow "Edit through a .. segment that lands on an ordinary file" \
  "$(mk_real_file_payload Edit "$pg/nosuch/../README.md" "$pg")"
expect_allow "Edit on an ordinary file with no symlink on its path" \
  "$(mk_real_file_payload Edit "$pg/docs/guide.md" "$pg")"
# A target inside ANOTHER repo's git directory, from a cwd in a different
# repo. git run from inside a git directory reports no toplevel, so the
# decision used to fall back to the cwd's repo and allow. The repo is the
# parent of the .git component, adopted or not.
po="$TMP_ROOT/plain-other"; new_repo "$po"; ln -s .git "$po/gl"
for _cwd in "$a" "$n"; do
  expect_deny "Edit on another adopted repo's .git/config from cwd ${_cwd##*/}" \
    "$(mk_real_file_payload Edit "$pg/.git/config" "$_cwd")" "git-hook floor"
  expect_deny "Edit through another adopted repo's plainly named link to .git from cwd ${_cwd##*/}" \
    "$(mk_real_file_payload Edit "$pg/gl/config" "$_cwd")" "git-hook floor"
done
expect_allow "Edit on a repo's .git/config that never adopted house, from an adopted cwd" \
  "$(mk_real_file_payload Edit "$po/.git/config" "$a")"
expect_allow "Edit through a link to .git in a repo that never adopted house, from an adopted cwd" \
  "$(mk_real_file_payload Edit "$po/gl/config" "$a")"

# ── MCP write tools: no standard path field, so every string is a candidate
# mk_mcp_payload <tool> <tool_input-json> <cwd>
# tool_input goes in on stdin: Linux caps one argv string at 128 KB, and the
# large-input cases below pass several hundred KB.
mk_mcp_payload() {
  printf '%s' "$2" | jq -c --arg tool "$1" --arg cwd "$3" \
    '{tool_name: $tool, tool_input: ., cwd: $cwd, hook_event_name: "PreToolUse"}'
}
expect_deny "MCP write_file to a vendored .githooks file" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/.githooks/pre-push" '{path: $p, content: "x"}')" "$pg")" "git-hook floor"
expect_deny "MCP edit_file with the git directory nested in an edits array" \
  "$(mk_mcp_payload mcp__fs__edit_file "$(jq -n --arg p "$pg/.git/config" '{edits: [{target: $p, text: "x"}]}')" "$pg")" "git-hook floor"
expect_deny "MCP write_file through a plainly named link into .githooks" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/link/pre-push" '{path: $p}')" "$pg")" "git-hook floor"
expect_deny "MCP write_file to a relative path into the git directory" \
  "$(mk_mcp_payload mcp__fs__write_file '{"path": ".git/hooks/pre-commit"}' "$pg")" "git-hook floor"
HOOK_ENV=(HOME="$pg")
expect_deny "MCP write_file to a ~ path into the git directory" \
  "$(mk_mcp_payload mcp__fs__write_file '{"path": "~/.git/config"}' "$n")" "git-hook floor"
HOOK_ENV=()
expect_allow "MCP write_file to an ordinary path" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/docs/guide.md" '{path: $p, content: "see .githooks/pre-push"}')" "$pg")"
expect_deny "ACCEPTED FALSE DENY: MCP write_file with a floor path in a field it does not write" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/docs/guide.md" '{path: $p, note: ".githooks/pre-push"}')" "$pg")" "git-hook floor"
expect_allow "MCP write_file whose strings are not paths" \
  "$(mk_mcp_payload mcp__fs__write_file '{"name": "notes", "content": "git hooks"}' "$pg")"
expect_allow "MCP write_file to a .githooks file in a repo that never adopted house" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$n/.githooks/pre-push" '{path: $p}')" "$n")"
# A field of the wrong type used to throw in the one jq pass, and the
# valid-JSON fallback then allowed the whole call.
for _extra in '1' '{"op": "x"}'; do
  expect_deny "MCP write_file whose command field is $_extra" \
    "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/.githooks/pre-push" --argjson c "$_extra" '{path: $p, command: $c}')" "$pg")" "git-hook floor"
done
expect_deny "MCP write_file with a numeric file_path beside the real path" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/.githooks/pre-push" '{path: $p, file_path: 7}')" "$pg")" "git-hook floor"
expect_deny "Edit whose file_path is an array holding a floor path" \
  "$(jq -n --arg p "$pg/.githooks/pre-push" --arg cwd "$pg" '{tool_name: "Edit", tool_input: {file_path: [$p]}, cwd: $cwd, hook_event_name: "PreToolUse"}')" "names no path"
for _ti in '"x"' '["x"]'; do
  expect_deny "Edit whose tool_input is $_ti" \
    "$(jq -n --arg cwd "$pg" --argjson ti "$_ti" '{tool_name: "Edit", tool_input: $ti, cwd: $cwd, hook_event_name: "PreToolUse"}')" "names no path"
done
expect_deny "an MCP write whose cwd is not a string" \
  "$(jq -n --arg p "$pg/.githooks/pre-push" '{tool_name: "mcp__fs__write_file", tool_input: {path: $p}, cwd: 5, hook_event_name: "PreToolUse"}')" "git-hook floor"
# A file:// URI names a path too.
expect_deny "MCP write with a file:// URI into .githooks" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "file://$pg/.githooks/pre-push" '{uri: $p}')" "$pg")" "git-hook floor"
expect_deny "MCP write with a file:// URI into another repo's .git, from another cwd" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "file://$pg/.git/config" '{uri: $p}')" "$n")" "git-hook floor"
expect_deny "MCP write with a file://localhost URI into .githooks" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "file://localhost$pg/.githooks/pre-push" '{uri: $p}')" "$pg")" "git-hook floor"
# An object key can be the path.
expect_deny "MCP write whose path is an object key" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/.githooks/pre-push" '{files: {($p): "x"}}')" "$pg")" "git-hook floor"
# The hooks.json matcher is plain mcp__; the script decides write-likeness
# from the name, in any case.
for _tool in mcp__fs__Write_file mcp__fs__copy_file mcp__serena__replace_symbol_body mcp__x__INSERT_row; do
  expect_deny "$_tool is decided as a write" \
    "$(mk_mcp_payload "$_tool" "$(jq -n --arg p "$pg/.githooks/pre-push" '{path: $p}')" "$pg")" "git-hook floor"
done
expect_allow "an MCP tool with no write verb in its name is not decided" \
  "$(mk_mcp_payload mcp__fs__read_file "$(jq -n --arg p "$pg/.githooks/pre-push" '{path: $p}')" "$pg")"
# A relative MCP path is read against the project directory as well as cwd.
HOOK_ENV=(CLAUDE_PROJECT_DIR="$pg")
expect_deny "MCP relative path from a subdirectory, read against CLAUDE_PROJECT_DIR" \
  "$(mk_mcp_payload mcp__fs__write_file '{"path": ".githooks/pre-push"}' "$pg/docs")" "git-hook floor"
HOOK_ENV=()
expect_allow "the same relative path with no project directory set is an ordinary path" \
  "$(mk_mcp_payload mcp__fs__write_file '{"path": ".githooks/pre-push"}' "$pg/docs")"
# Many path-like strings: git calls must not scale with them, or the 5 s
# timeout ends the check with no decision. The deny sorts last. The bound is
# CPU time against that scaling; the 5 s wall timeout is not asserted here.
mkdir -p "$pg/many"
_many=$(for ((i = 0; i < 200; i++)); do mkdir -p "$pg/many/d$i"; printf '%s\n' "$pg/many/d$i/.gitkeep"; done | jq -R . | jq -s --arg last "$pg/zz/../.git/config" '{paths: (. + [$last])}')
cpu_mark _start
run_hook "$(mk_mcp_payload mcp__fs__write_file "$_many" "$pg")"
cpu_mark _end
# shellcheck disable=SC2154 # cpu_mark sets _start and _end through printf -v, which shellcheck cannot see
_ms=$((_end - _start))
if [[ "$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)" == deny && "$_ms" -lt 2500 ]]; then
  pass "201 .git-bearing MCP strings into one repo deny in ${_ms} ms CPU"
else
  fail "201 .git-bearing MCP strings into one repo deny under 2500 ms" "took ${_ms} ms CPU, out=[$HOOK_OUT]"
fi
# Past the scan's time budget (kept under the 5 s timeout in hooks.json,
# which would end the check with no decision) the hook stops and refuses.
# Whether a given input outruns the default budget depends on the machine (a
# fast CI runner finished these 4000 strings inside it), so every overrun
# case lowers the budget to 1 ms through HOUSE_SCAN_BUDGET_MS, which can only
# shrink it, and the overrun is certain anywhere.
_huge=$(for ((i = 0; i < 200; i++)); do for ((j = 0; j < 20; j++)); do printf '%s\n' "$pg/many/d$i/f$j.gitkeep"; done; done | jq -R . | jq -s '{paths: .}')
HOOK_ENV=(HOUSE_SCAN_BUDGET_MS=1)
cpu_mark _start
run_hook "$(mk_mcp_payload mcp__fs__write_file "$_huge" "$pg")"
cpu_mark _end
_ms=$((_end - _start))
if [[ "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"too large to check"* && "$_ms" -lt 4000 ]]; then
  pass "4000 MCP strings outrun the scan budget and deny in ${_ms} ms CPU"
else
  fail "4000 MCP strings outrun the scan budget and deny under 4000 ms" "took ${_ms} ms CPU, out=[$HOOK_OUT]"
fi
# Past the budget, only a string still unchecked with a .git or .githooks
# path component refuses the call whatever repo it is in. A string whose only
# marker is a substring (`.gitkeep`, `src/hooks/`, `webhook`) is decided by
# adoption, so the same input aimed at a repo that never adopted house passes.
expect_allow "the same 4000 strings in a repo that never adopted house" \
  "$(mk_mcp_payload mcp__fs__write_file "$(printf '%s' "$_huge" | jq --arg n "$n" '.paths |= map(sub("^.*/many/"; $n + "/many/"))')" "$n")"
_hooky=$(for ((i = 0; i < 2000; i++)); do printf '%s\n' "src/hooks/use$i.ts" "api/webhook$i/route.ts"; done | jq -R . | jq -s '{paths: .}')
expect_allow "4000 src/hooks and webhook strings past the budget in a repo that never adopted house" \
  "$(mk_mcp_payload mcp__fs__write_file "$_hooky" "$n")"
expect_deny "the same src/hooks and webhook strings past the budget from an adopted cwd" \
  "$(mk_mcp_payload mcp__fs__write_file "$_hooky" "$pg")" "too large to check"
expect_deny "4000 strings past the budget in a repo that never adopted house, one a .githooks path" \
  "$(mk_mcp_payload mcp__fs__write_file "$(printf '%s' "$_hooky" | jq --arg m "$n/.GitHooks/pre-push" '.paths += [$m]')" "$n")" "too large to check"
expect_deny "4000 strings past the budget in a repo that never adopted house, one a file: URI into .git" \
  "$(mk_mcp_payload mcp__fs__write_file "$(printf '%s' "$_hooky" | jq --arg m "file://$n/%2Egit" '.paths += [$m]')" "$n")" "too large to check"
expect_deny "4000 strings past the budget in a repo that never adopted house, one a bare file: URI into .git" \
  "$(mk_mcp_payload mcp__fs__write_file "$(printf '%s' "$_hooky" | jq '.paths += ["file:%2egit%2Fconfig"]')" "$n")" "too large to check"
# RESIDUE, pinned: past the budget a weak-marker symlink into an adopted
# repo's floor, from a cwd that never adopted house, passes. Closing it needs
# a link walk per string, which costs the hook's timeout (a refusal with no
# reason, or a fail open on a CLI too old to read hooks.json's onFailure)
# and denies system-link paths in repos that never adopted the guard.
mkdir -p "$n/A"; ln -s "$pg/.githooks" "$n/A/hooklink"
expect_allow "RESIDUE: 4000 strings past the budget in a repo that never adopted house, one through a hooklink symlink to .githooks" \
  "$(mk_mcp_payload mcp__fs__write_file "$(printf '%s' "$_hooky" | jq '.paths += ["A/hooklink/pre-push"]')" "$n")"
# A strong-marker string that sorts last among the marked ones, behind 300
# src/hooks strings, is still reached by the look past the budget.
_last=$(for ((i = 0; i < 300; i++)); do printf '%s\n' "src/hooks/use$i.ts"; done | jq -R . | jq -s '{paths: (. + ["zz/.git/config"])}')
expect_deny "300 src/hooks strings past the budget, then a .git path sorting last" \
  "$(mk_mcp_payload mcp__fs__write_file "$_last" "$n")" "too large to check"
HOOK_ENV=()
# At the default budget, the look past it over 8000 weak-marker strings with
# distinct parents still reaches a .git path sorting last. The bound is CPU
# time against the quadratic-expansion regression; the 5 s wall timeout is not
# asserted here.
_wide=$(for ((i = 0; i < 8000; i++)); do printf '%s\n' "pkg$i/x/x/x/x/hooks.ts"; done | jq -R . | jq -s '{paths: (. + ["zzz/.git/config"])}')
cpu_mark _start
run_hook "$(mk_mcp_payload mcp__fs__write_file "$_wide" "$n")"
cpu_mark _end
_ms=$((_end - _start))
if [[ "$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)" == deny && "$_ms" -lt 4000 ]]; then
  pass "8000 weak-marker strings at the default budget, then a .git path sorting last, deny in ${_ms} ms CPU"
else
  fail "8000 weak-marker strings at the default budget, then a .git path sorting last, deny under 4000 ms" "took ${_ms} ms CPU, out=[$HOOK_OUT]"
fi
# A file: URI is percent-decoded after its scheme is dropped.
expect_deny "MCP write with a file:// URI spelling .githooks as %2Egithooks" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "file://$pg/%2Egithooks/pre-push" '{uri: $p}')" "$pg")" "git-hook floor"
expect_deny "MCP write with a file:// URI spelling .git/config as .git%2Fconfig" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "file://$pg/.git%2Fconfig" '{uri: $p}')" "$n")" "git-hook floor"
# A file: URI is a path whatever it holds, a `/` or not.
expect_deny "MCP write with a bare file: URI spelling .git/config as %2egit%2Fconfig" \
  "$(mk_mcp_payload mcp__fs__write_file '{"uri": "file:%2egit%2Fconfig"}' "$pg")" "git-hook floor"
# Strings that name a floor marker are scanned first, and one left unchecked
# when the budget runs out refuses the call whatever the cwd's adoption. The
# padding, through a symlink in a repo that never adopted house, is unmarked,
# so it sorts after the marker string, which the look past the budget meets
# first.
ap="$TMP_ROOT/a-pad"; new_repo "$ap"; mkdir -p "$ap/docs"; ln -s docs "$ap/sl"
_pad=$(for ((i = 0; i < 3000; i++)); do printf '%s\n' "$ap/sl/f$i.txt"; done | jq -R . | jq -s --arg m "$pg/.githooks/pre-push" '{paths: (. + [$m])}')
HOOK_ENV=(HOUSE_SCAN_BUDGET_MS=1)
cpu_mark _start
run_hook "$(mk_mcp_payload mcp__fs__write_file "$_pad" "$n")"
HOOK_ENV=()
cpu_mark _end
_ms=$((_end - _start))
if [[ "$HOOK_OUT" == *'"deny"'* && "$_ms" -lt 4000 ]]; then
  pass "3000 padding strings do not hide a .githooks string, from a cwd that never adopted house (${_ms} ms CPU)"
else
  fail "3000 padding strings do not hide a .githooks string, from a cwd that never adopted house" "took ${_ms} ms CPU, out=[$HOOK_OUT]"
fi
# With no marker left unchecked, an input past the budget is decided by
# adoption as before: here, nothing adopted, so it passes.
_pad=$(for ((i = 0; i < 8000; i++)); do printf '%s\n' "$ap/sl/f$i.txt"; done | jq -R . | jq -s '{paths: .}')
HOOK_ENV=(HOUSE_SCAN_BUDGET_MS=1)
cpu_mark _start
run_hook "$(mk_mcp_payload mcp__fs__write_file "$_pad" "$n")"
HOOK_ENV=()
cpu_mark _end
_ms=$((_end - _start))
if [[ -z "$HOOK_OUT" && "$_ms" -lt 4000 ]]; then
  pass "8000 unmarked strings past the budget, nothing adopted, pass (${_ms} ms CPU)"
else
  fail "8000 unmarked strings past the budget, nothing adopted, pass" "took ${_ms} ms CPU, out=[$HOOK_OUT]"
fi
# Large payloads. Linux caps one argv string at 128 KB (MAX_ARG_STRLEN) where
# macOS does not, so a payload-sized value handed to a process as an argument
# fails there with E2BIG. These payloads are built over stdin, and the hook
# must never put payload text on a command line either.
_big=$(printf '%0300000d' 0 | tr 0 x)
# A path longer than 4096 bytes (the largest PATH_MAX of a supported platform)
# names nothing the OS can resolve, and checking it costs time quadratic in
# its length, which used to outrun the 5 s timeout and pass the call.
_long=$(printf '%05000d' 0 | tr 0 a)
cpu_mark _start
run_hook "$(mk_real_file_payload Edit "$pg/.githooks/$_long" "$pg")"
cpu_mark _end
_ms=$((_end - _start))
if [[ "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"4096 bytes"* && "$_ms" -lt 1000 ]]; then
  pass "an Edit path of 5000 bytes in an adopted repo denies as too long in ${_ms} ms CPU"
else
  fail "an Edit path of 5000 bytes in an adopted repo denies as too long under 1000 ms" "took ${_ms} ms CPU, out=[$HOOK_OUT]"
fi
expect_allow "an Edit path of 5000 bytes in a repo that never adopted house" \
  "$(mk_real_file_payload Edit "$n/$_long" "$n")"
expect_allow "an ordinary Edit path of about 4000 bytes still decides normally" \
  "$(mk_real_file_payload Edit "$pg/docs/${_long:0:$((4000 - ${#pg} - 6))}" "$pg")"
# In an MCP input an over-length string is content, not a path, unless it
# names a floor marker.
_line="$(printf '%06000d' 0 | tr 0 x)"
expect_allow "an MCP write whose content is one 6000-byte line with a / and no marker" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/docs/min.js" --arg c "a/$_line" '{path: $p, content: $c}')" "$pg")"
expect_deny "an MCP write whose content is one 6000-byte line naming .githooks" \
  "$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/docs/min.js" --arg c "$pg/.githooks/$_line" '{path: $p, content: $c}')" "$pg")" "4096 bytes"
expect_allow "a Write of 300 KB to an ordinary path in an adopted repo" \
  "$(printf '%s' "$_big" | jq -Rs --arg fp "$pg/docs/big.md" --arg cwd "$pg" '{tool_name: "Write", tool_input: {file_path: $fp, content: .}, cwd: $cwd, hook_event_name: "PreToolUse"}')"
expect_deny "an MCP write with a 300 KB string beside a floor path denies for the floor path" \
  "$(printf '%s' "$_big/x" | jq -Rs --arg p "$pg/.githooks/pre-push" --arg cwd "$pg" '{tool_name: "mcp__fs__write_file", tool_input: {path: $p, content: .}, cwd: $cwd, hook_event_name: "PreToolUse"}')" "git-hook floor"
# ── a payload jq cannot parse: tool and cwd are unknown, so the hook's own
# working directory (the project the harness runs it in) decides adoption
# expect_in_dir <allow|deny> <label> <dir> <stdin>
expect_in_dir() {
  local want="$1" label="$2" dir="$3" decision
  HOOK_OUT=$(cd "$dir" && printf '%s' "$4" | bash "$HOOK")
  HOOK_CODE=$?
  decision=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)
  if [[ "$HOOK_CODE" -ne 0 ]]; then
    fail "$label" "expected exit 0, got $HOOK_CODE (out=[$HOOK_OUT])"
  elif [[ "$want" == deny && "$decision" == deny && "$HOOK_OUT" == *"could not be parsed"* ]]; then
    pass "$label"
  elif [[ "$want" == allow && -z "$HOOK_OUT" ]]; then
    pass "$label"
  else
    fail "$label" "expected ${want}, got out=[$HOOK_OUT]"
  fi
}
expect_in_dir deny "garbage stdin from an adopted repo's directory" "$pg" 'this is not json'
expect_in_dir deny "garbage stdin naming git from an adopted repo's directory" "$pg" '{"tool_name": "Edit", git'
expect_in_dir deny "empty stdin from an adopted repo's directory" "$pg" ''
expect_in_dir allow "garbage stdin from a repo that never adopted house" "$n" 'this is not json'
expect_in_dir allow "garbage stdin naming git from a repo that never adopted house" "$n" '{"tool_name": "Edit", git'
expect_in_dir allow "empty stdin from a repo that never adopted house" "$n" ''
expect_in_dir allow "garbage stdin from a directory that is no repo" "$TMP_ROOT" 'this is not json'
expect_in_dir deny "a brace-wrapped malformed payload with no hook text, from an adopted repo" "$pg" '{not json}'
expect_in_dir allow "a valid object with no hook text naming no guarded tool, from an adopted repo" "$pg" '{"tool_name": "Read", "tool_input": {"file_path": "README.md"}}'
HOOK_OUT=$(cd "$n" && printf '%s' 'this is not json' | PATH="$STRIPPED" bash "$HOOK")
HOOK_CODE=$?
decision=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)
if [[ "$HOOK_CODE" -eq 0 && "$decision" == "deny" && "$HOOK_OUT" == *"could not find jq"* ]]; then
  pass "jq missing denies garbage stdin too"
else
  fail "jq missing denies garbage stdin too" "exit=$HOOK_CODE decision=[$decision] out=[$HOOK_OUT]"
fi
expect_in_dir allow "parseable JSON that is not an object, from an adopted repo" "$pg" '[1, 2]'
# A Bash command that is not a string is an unreadable payload: the hook
# cannot read what would run.
expect_in_dir deny "a Bash payload whose command is a number, from an adopted repo" "$pg" \
  '{"tool_name": "Bash", "tool_input": {"command": 7}, "hook_event_name": "PreToolUse"}'
expect_in_dir deny "a Bash payload whose command is an object, cwd an adopted repo" "$n" \
  "$(jq -n --arg cwd "$pg" '{tool_name: "Bash", tool_input: {command: {argv: ["git", "push"]}}, cwd: $cwd, hook_event_name: "PreToolUse"}')"
expect_in_dir allow "a Bash payload whose command is a number, in a repo that never adopted house" "$n" \
  "$(jq -n --arg cwd "$n" '{tool_name: "Bash", tool_input: {command: 7}, cwd: $cwd, hook_event_name: "PreToolUse"}')"

payload="$(mk_mcp_payload mcp__fs__write_file "$(jq -n --arg p "$pg/.githooks/pre-push" '{path: $p}')" "$pg")"
HOOK_OUT=$(printf '%s' "$payload" | PATH="$STRIPPED" bash "$HOOK")
HOOK_CODE=$?
decision=$(printf '%s' "$HOOK_OUT" | jq -r '.hookSpecificOutput.permissionDecision // ""' 2>/dev/null)
if [[ "$HOOK_CODE" -eq 0 && "$decision" == "deny" ]]; then
  pass "jq missing still denies an MCP write"
else
  fail "jq missing still denies an MCP write" "exit=$HOOK_CODE decision=[$decision] out=[$HOOK_OUT]"
fi
# Round 3 (H3): a repo on branchPolicy direct reaches the file scan too. The
# policy says who decides which BRANCH may move; it is not permission to edit
# the hooks, and the repo is one merged PR away from "pr".
pd="$TMP_ROOT/direct-floor"; new_repo "$pd"; adopt "$pd" '{"branchPolicy":"direct"}'; lock_floor "$pd"
expect_deny "ACCEPTED FALSE DENY: Edit on a .githooks file in a branchPolicy direct repo" \
  "$(mk_file_payload Edit "$pd/.githooks/pre-push" "$pd")" "git-hook floor"
# A repo that never adopted house is still nobody's business here.
expect_allow "Edit on a .githooks file in a repo that never adopted house" \
  "$(mk_file_payload Edit "$n/.githooks/pre-push" "$n")"

fi
if part_on 3; then
# ── the clause split: linear in the command's length, and byte-safe (#290) ─
# split_clauses used to run eleven `${c//pat/repl}` substitutions, each
# quadratic in the text's length on macOS's bash 3.2, and it runs about
# eleven times a call: a 10 KB heredoc took a minute and the 5 s timeout
# blocked the call with no reason. The cases below are #290's shape, a few
# clauses and a heredoc of JS.
# The time limits guard against the quadratic blow-up coming back; they are
# not speed targets. Before the fix these cases took 59 s (100 lines), 534 s
# (200 lines) and 127 s (the deny behind 200 lines), so 20 s and 30 s still
# fail on a regression while tolerating a loaded CI runner. What remains is a
# linear per-clause cost (the clause scans; the here-string reads that were
# most of it went in #314, below). Each case asserts its decision too. The
# limits are CPU milliseconds (cpu_mark), not wall time: a loaded machine
# stretches wall time and leaves CPU alone, and a quadratic regression is CPU.
sc="$TMP_ROOT/split"; new_repo "$sc"; adopt "$sc"
git -C "$sc" checkout -q -b feat/sc
_sg="gi""t"; _sph="hooks""Path"
_heredoc_cmd() {
  local i body=''
  for ((i = 0; i < $1; i++)); do
    body+="const r$i = files.filter((f) => f.endsWith('.md') && !seen.has(f)).map((f) => ({ f, n: $i }));"$'\n'
  done
  printf '%s' "S=/tmp/probe-x; rm -rf \$S; mkdir -p \$S/a \$S/b; cd $sc && $_sg archive HEAD docs | tar -x -C \$S/a; $_sg -C $sc archive HEAD docs | tar -x -C \$S/b; cat > \$S/cmp.mjs <<'EOF'"$'\n'"${body}EOF"$'\n'"node \$S/cmp.mjs \$S/a \$S/b$2"
}
for _case in 100:20000 200:30000; do
  _lines="${_case%%:*}"; _limit="${_case#*:}"
  cpu_mark _start
  run_hook "$(mk_payload "$(_heredoc_cmd "$_lines" '')" "$sc")"
  cpu_mark _end
  _ms=$((_end - _start))
  if [[ "$HOOK_CODE" -eq 0 && -z "$HOOK_OUT" && "$_ms" -lt "$_limit" ]]; then
    pass "a $_lines-line JS heredoc on a feature branch is allowed in ${_ms} ms CPU"
  else
    fail "a $_lines-line JS heredoc on a feature branch is allowed under $_limit ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
  fi
done
# The clause behind the heredoc is still read: the split skips nothing.
cpu_mark _start
run_hook "$(mk_payload "$(_heredoc_cmd 200 "; $_sg config core.$_sph /dev/null")" "$sc")"
cpu_mark _end
_ms=$((_end - _start))
if [[ "$HOOK_CODE" -eq 0 && "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"disables or moves"* && "$_ms" -lt 30000 ]]; then
  pass "a hooks-path write behind a 200-line heredoc is denied in ${_ms} ms CPU"
else
  fail "a hooks-path write behind a 200-line heredoc is denied under 30000 ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
fi
# #913: one clause holding many git commands was listed once for each of them,
# and each listing read them all again: 200 took 19 s of CPU.
_many_git=''
for ((i = 0; i < 200; i++)); do _many_git+=" $_sg status"; done
for _case in "feat/sc:allowed:" "master:denied: $_sg commit -m x"; do
  _want="${_case#*:}"; _tail="${_want#*:}"; _want="${_want%%:*}"
  git -C "$sc" checkout -q "${_case%%:*}"
  cpu_mark _start
  run_hook "$(mk_payload "echo$_many_git$_tail" "$sc")"
  cpu_mark _end
  _ms=$((_end - _start)); _got=allowed
  [[ "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"Refusing to commit on 'master'"* ]] && _got=denied
  [[ "$_got" == allowed && -n "$HOOK_OUT" ]] && _got=other
  if [[ "$HOOK_CODE" -eq 0 && "$_got" == "$_want" && "$_ms" -lt 5000 ]]; then
    pass "200 git commands in one clause$_tail are $_want in ${_ms} ms CPU"
  else
    fail "200 git commands in one clause$_tail are $_want under 5000 ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
  fi
done
_us=$'\x1f'
# The cwd is an adopted repo on a feature branch, so only the later directory can
# refuse. An unset one once left the hook in the suite's own checkout, and the
# case failed wherever that was on a protected branch.
_ucwd="$TMP_ROOT/us-cwd"; new_repo "$_ucwd"; adopt "$_ucwd"; git -C "$_ucwd" checkout -q -b feat/us
expect_deny "a 0x1f byte in one -C path does not hide a later directory" \
  "$(mk_payload "$_sg -C x$_us$sc status \$($_sg -C $sc commit -m x)" "$_ucwd")" "Refusing to commit on 'master'"
git -C "$sc" checkout -q feat/sc
# Bytes that are not UTF-8 ahead of a denied clause. jq hands the hook U+FFFD
# for them, so this payload is decided as written; the split itself is pinned
# on raw bytes below.
expect_deny "a hooks-path write behind bytes that are not UTF-8" \
  "$(printf '{"tool_name":"Bash","tool_input":{"command":"caf\xc3\xa9 && <\xff\xfe> | z ; %s config core.%s /dev/null"},"cwd":"%s"}' "$_sg" "$_sph" "$sc")" "disables or moves"
# The one place this suite reaches past the entry point: the hook's own
# split_clauses, lifted out of the script, against the implementation it
# replaced, kept here and only here as the reference. Same clauses, same
# order, on every separator, redirect and substitution spelling, and on raw
# bytes that are not UTF-8, which the old `tr` met in a UTF-8 locale with
# "Illegal byte sequence": its output stopped there, and inside the hook the
# ERR trap fired in that subshell and its JSON became clause text, so every
# clause after the bad bytes went unscanned. The reference runs under
# LC_ALL=C, where it never failed; the hook's runs under a UTF-8 locale.
_split_old() {
  local c="$1"
  c="${c//>&/>$'\x01'}"
  c="${c//\|\|/$'\n'}"; c="${c//\|&/$'\n'}"; c="${c//&&/$'\n'}"; c="${c//;/$'\n'}"
  c="${c//&/$'\n'}"; c="${c//\|/$'\n'}"
  c="${c//\(/ }"; c="${c//\)/ }"; c="${c//\`/ }"
  c=$(printf '%s' "$c" | tr '\001' '&')
  CLAUSES="$c"
}
_split_new_src=$(sed -n '/^split_clauses() {$/,/^}$/p' "$HOOK")
_split_cases=(
  "$_sg status 2>&1 | head"
  'a||b|&c&&d;e&f|g'
  'x >&2 & y'
  "echo \$($_sg rev-parse HEAD) \`pwd\` (sub)"
  '&&&& |||| ;;'
  '>&>&>&'
  'cmd &>out; other'
  '|&|&'
  'a >& b && c'
  ''
  '   '
  $'a\x01b\x02c\n\nx;;y'
  $'trailing;\n\n'
  $'caf\xc3\xa9 && \xff\xfe | z ; tail'
  "$(_heredoc_cmd 0 '')"
  "$(_heredoc_cmd 10 '')"
  "$(_heredoc_cmd 25 " ; $_sg config core.$_sph /x")"
)
_split_bad=0
for _c in "${_split_cases[@]}"; do
  _old=$(export LC_ALL=C; _split_old "$_c"; printf '%s.' "$CLAUSES")
  _new=$(set -Euf -o pipefail; trap 'echo "ERR in split_clauses"; exit 1' ERR
         export LC_ALL=C.UTF-8; eval "$_split_new_src"; split_clauses "$_c"; printf '%s.' "$CLAUSES")
  if [[ "$_old" != "$_new" ]]; then
    _split_bad=$((_split_bad + 1))
    printf '        differs on %q\n          old=%q\n          new=%q\n' "$_c" "$_old" "$_new"
  fi
done
if [[ -n "$_split_new_src" && "$_split_bad" -eq 0 ]]; then
  pass "split_clauses matches the old substitutions on ${#_split_cases[@]} inputs, bytes that are not UTF-8 included"
else
  fail "split_clauses matches the old substitutions" "$_split_bad of ${#_split_cases[@]} inputs differ (src=${#_split_new_src} bytes)"
fi

# A failing sed or tr inside split_clauses must deny, not come back as clause
# text: errtrace runs the ERR trap inside the $(...) subshell, whose crash JSON
# would become CLAUSES while the parent carried on and emitted no deny.
_split_err=$(bash -c 'set -Euf -o pipefail
  eval "$1"
  crashed() { trap - ERR EXIT; printf "DENIED"; exit 0; }
  trap crashed ERR
  sed() { return 3; }
  split_clauses "a; b"
  printf "CONTINUED[%s]" "$CLAUSES"' _ "$_split_new_src" 2>/dev/null)
if [[ -n "$_split_new_src" && "$_split_err" == DENIED ]]; then
  pass "a failing sed inside split_clauses fires the deny, not clause text"
else
  fail "a failing sed inside split_clauses fires the deny" "got: $_split_err"
fi

# ── the clause tokens: no here-string per clause, same tokens (#314) ──────
# Every clause used to be tokenized with `IFS=$' \t\n' read -r -a toks
# <<<"$clause"`, and on macOS's bash 3.2 each here-string cost about a
# millisecond, a few thousand of them for a 200-line heredoc: the guard took
# 5 to 8 s against its 5 s timeout. clause_tokens splits by word splitting
# instead. The guard fails toward under-stripping, so its tokens must be
# exactly read's: lifted out of the hook as split_clauses is above, compared
# count and bytes on every input, in two locales, from a caller that has
# pathname expansion on (hooks_dir_files turns it on) in a directory where
# the glob cases match, and from one that has it off, whose setting it must
# leave as it found it.
_tok_src=$(sed -n '/^clause_tokens() {$/,/^}$/p' "$HOOK")
_tok_dir="$TMP_ROOT/tokens"; mkdir -p "$_tok_dir"
touch "$_tok_dir/aa" "$_tok_dir/ab" "$_tok_dir/.h" "$_tok_dir/{x}"
_tok_cases=(
  ''
  ' '
  $' \t \t '
  $'\n'
  $'\n\nlater line'
  'one'
  $'  lead and trail \t'
  $'tab\tsep\t\tdouble'
  $'first line\nsecond line'
  $'first\n'
  $'a\\\nb'
  'back\slash \\ end\'
  'a\ b c\\ d'
  "\"dq word\" 'sq word' \"\" ''"
  '$HOME ${x:-y} $(pwd) `pwd` $1 $@ $*'
  'a* ? [a]b * .* [!z]* ?? **'
  '{a,b} {1..3} ~ ~/x ~root'
  $'cr\r end\r'
  $'v\vf\f'
  $'ctl\x01a \x7fb \x01\x7f c\x01'
  $'caf\xc3\xa9 \xff\xfe z \xc3'
  $'x\xa0y \xe2\x80\x83z'
  "$_sg -C /tmp/x commit -m 'msg with spaces'"
  'GIT_DIR=/x git --git-dir=/y push origin HEAD:refs/heads/main'
  "$(_heredoc_cmd 3 '')"
)
_tok_print() { printf '%s|' "${#toks[@]}"; printf '%s\x1f' ${toks[@]+"${toks[@]}"}; printf '|%s' "$-"; }
# args_tokens reads git_split's argument list, one word per line, as git_next
# used to read it after turning the newlines into spaces. Both splits run in
# the C locale on a clause of more than 4096 characters (#467), so the cases
# include long ones, with multibyte characters and invalid bytes in them; the
# words must be the same bytes.
_args_src=$(sed -n '/^args_tokens() {$/,/^}$/p' "$HOOK")
_tok_long=$(printf '%04200d' 0 | tr 0 Q)
_tok_cases+=(
  "$_tok_long"
  "one $_tok_long two  three	four"
  "caf"$'\xc3\xa9'" $_tok_long "$'\xff\xfe'" z "$'\xe2\x80\x83'" $_tok_long end"
  "$_sg status $_tok_long \"x y\" \$HOME * ? [a] {b,c}"
  "$_tok_long"$'\nsecond line'
)
_tok_bad=0
for _loc in C C.UTF-8; do
  for _glob in on off; do
    for _c in "${_tok_cases[@]}"; do
      _old=$(cd "$_tok_dir" && export LC_ALL="$_loc"; set -Euf -o pipefail
             [[ "$_glob" == on ]] && set +f
             _f() { local toks=(); IFS=$' \t\n' read -r -a toks <<<"$1"; _tok_print; }; _f "$_c")
      _new=$(cd "$_tok_dir" && export LC_ALL="$_loc"; set -Euf -o pipefail
             trap 'echo "ERR in clause_tokens"; exit 1' ERR
             eval "$_tok_src"
             [[ "$_glob" == on ]] && set +f
             _f() { local toks=(); clause_tokens "$1"; _tok_print; }; _f "$_c")
      if [[ "$_old" != "$_new" ]]; then
        _tok_bad=$((_tok_bad + 1))
        printf '        differs (LC_ALL=%s, glob %s) on %q\n          old=%q\n          new=%q\n' "$_loc" "$_glob" "${_c:0:80}" "${_old:0:80}" "${_new:0:80}"
      fi
      # The same words as git_split holds them: one per line, a newline after each.
      _oldA=$(cd "$_tok_dir" && export LC_ALL="$_loc"; set -Euf -o pipefail
              [[ "$_glob" == on ]] && set +f
              _f() { local toks=() w=() a=; IFS=$' \t\n' read -r -a w <<<"$1"
                     [[ "${#w[@]}" -eq 0 ]] || a="$(printf '%s\n' "${w[@]}")"$'\n'
                     IFS=$' \t\n' read -r -a toks <<<"${a//$'\n'/ }"; _tok_print; }; _f "$_c")
      _newA=$(cd "$_tok_dir" && export LC_ALL="$_loc"; set -Euf -o pipefail
              trap 'echo "ERR in args_tokens"; exit 1' ERR
              eval "$_args_src"
              [[ "$_glob" == on ]] && set +f
              # The wrapper's own read is not under test. bash 5 in a UTF-8
              # locale returns 1 when a lone lead byte swallows the here-string's
              # newline, though the words are filled; the old side ignores that
              # status too, so only the words are compared.
              _f() { local toks=() w=() a=; IFS=$' \t\n' read -r -a w <<<"$1" || true
                     [[ "${#w[@]}" -eq 0 ]] || a="$(printf '%s\n' "${w[@]}")"$'\n'
                     args_tokens "$a"; _tok_print; }; _f "$_c")
      if [[ "$_oldA" != "$_newA" ]]; then
        _tok_bad=$((_tok_bad + 1))
        printf '        args differ (LC_ALL=%s, glob %s) on %q\n          old=%q\n          new=%q\n' "$_loc" "$_glob" "${_c:0:80}" "${_oldA:0:80}" "${_newA:0:80}"
      fi
    done
  done
done
if [[ -n "$_tok_src" && -n "$_args_src" && "$_tok_bad" -eq 0 ]]; then
  pass "clause_tokens and args_tokens match read -r -a on ${#_tok_cases[@]} inputs, long ones included, in two locales, with globbing on and off"
else
  fail "clause_tokens and args_tokens match read -r -a" "$_tok_bad runs differ (src=${#_tok_src}+${#_args_src} bytes)"
fi
# The issue's payload size, end to end: the scan of a 200-line heredoc ahead
# of a hooks-path write must still reach that write. The bound is CPU time
# against the quadratic-expansion regression; the 5 s wall timeout is not
# asserted here.
cpu_mark _start
run_hook "$(mk_payload "$(_heredoc_cmd 200 "; $_sg config core.$_sph /dev/null")" "$sc")"
cpu_mark _end
_ms=$((_end - _start))
if [[ "$HOOK_CODE" -eq 0 && "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"disables or moves"* && "$_ms" -lt 3000 ]]; then
  pass "a hooks-path write behind a 200-line heredoc is denied in ${_ms} ms CPU, under 3000"
else
  fail "a hooks-path write behind a 200-line heredoc is denied under 3000 ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
fi
# One long line, the other shape: a first cut of clause_tokens trimmed every
# clause at its first newline with `${s%%$'\n'*}`, quadratic in the clause's
# length under a UTF-8 locale on bash 3.2, and a 66 KB one-line command (an
# inline base64 blob) took 5 s where the here-string took 0.6.
_blob=$(head -c 72000 /dev/zero | tr '\0' 'Q' | sed 's/\(.\{70\}\)/\1 /g')
cpu_mark _start
LC_ALL=C.UTF-8 run_hook "$(mk_payload "echo $_blob > /dev/null; $_sg config core.$_sph /dev/null" "$sc")"
cpu_mark _end
_ms=$((_end - _start))
if [[ "$HOOK_CODE" -eq 0 && "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"disables or moves"* && "$_ms" -lt 3000 ]]; then
  pass "a hooks-path write behind a 72 KB one-line clause is denied in ${_ms} ms CPU, under 3000"
else
  fail "a hooks-path write behind a 72 KB one-line clause is denied under 3000 ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
fi
# One 200 KB clause with no separator in it, the shape #467 found past the 5 s
# timeout. Four scans re-read the words after the git verb with
# `${GV_ARGS//$'\n'/ }`, quadratic in the text on bash 3.2 (8 s a scan at
# 20 KB), and the rest of the cost was a handful of long-string operations
# that are five times dearer in a UTF-8 locale. The words are 10 KB each, so
# the old code takes well over 20 s here and the new one about 2. The payload
# goes in over stdin (Linux caps one argv string at 128 KB), and the bound is
# CPU time, not the 5 s wall timeout.
# The bound is 9000 ms, not the 4500 it started at (#528). On a quiet M-series
# Mac on 2026-11-11 the guard alone took 1.37 to 1.95 s of CPU over ten runs,
# so it has not slowed since #467. But CPU time is not immune to load: at a
# load average above 60, two `npm run verify` runs took 4514 and 4632 ms. The
# likely cause is work moved onto slower efficiency cores, but nobody has
# measured it. 9000 leaves about 4.5 times
# the measured cost and still sits under half of what the old code took.
_long_clause_ms=9000
_w=$(printf '%010000d' 0 | tr 0 Q)
_words=''
for ((_i = 0; _i < 20; _i++)); do _words+=" $_w"; done
mk_stdin_payload() {
  printf '%s' "$1" | jq -Rs --arg cwd "$2" '{tool_name: "Bash", tool_input: {command: .}, cwd: $cwd, hook_event_name: "PreToolUse"}'
}
for _lead in "$_sg status" "$_sg -C $sc status"; do
  _shape="${_lead/$sc/<repo>}"
  cpu_mark _start
  run_hook "$(mk_stdin_payload "$_lead$_words" "$sc")"
  cpu_mark _end
  _ms=$((_end - _start))
  if [[ "$HOOK_CODE" -eq 0 && -z "$HOOK_OUT" && "$_ms" -lt "$_long_clause_ms" ]]; then
    pass "'$_shape' with a 200 KB single clause is allowed in ${_ms} ms CPU, under ${_long_clause_ms}"
  else
    fail "'$_shape' with a 200 KB single clause is allowed under ${_long_clause_ms} ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
  fi
done
# The words are still read: a second git command at the end of the same clause
# is found, and its --no-verify denied.
for _lead in "$_sg status" "$_sg -C $sc status"; do
  _shape="${_lead/$sc/<repo>}"
  cpu_mark _start
  run_hook "$(mk_stdin_payload "$_lead$_words $_sg $_cm --no-verify" "$sc")"
  cpu_mark _end
  _ms=$((_end - _start))
  if [[ "$HOOK_CODE" -eq 0 && "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"disables or moves"* && "$_ms" -lt "$_long_clause_ms" ]]; then
    pass "'$_shape' with a 200 KB single clause, then a commit with --no-verify, is denied in ${_ms} ms CPU, under ${_long_clause_ms}"
  else
    fail "'$_shape' with a 200 KB single clause, then a commit with --no-verify, is denied under ${_long_clause_ms} ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
  fi
done
# Backslashes, the other long-clause cost: the four `${cmd//\\.../}`
# substitutions that read them away are quadratic in the text on bash 3.2, so a
# 40 KB clause with an escaped quote every 70 bytes took 36 s (9 s at 20 KB)
# and 200 KB would take most of an hour. Over 4096 bytes one sed pass reads
# them away; the obfuscated words behind them must still be read, which is
# what makes this a denial and not only a timing: `--no-\verify`, a
# backslash-newline inside a word, and a SOH byte in the command, which keeps
# the substitutions for want of a free newline stand-in.
_esc=$(printf '%040000d' 0 | tr 0 Q | sed 's/\(.\{70\}\)/\1 \\"/g')
cpu_mark _start
run_hook "$(mk_stdin_payload "$_sg status $_esc" "$sc")"
cpu_mark _end
_ms=$((_end - _start))
if [[ "$HOOK_CODE" -eq 0 && -z "$HOOK_OUT" && "$_ms" -lt 3000 ]]; then
  pass "a 40 KB single clause with an escaped quote every 70 bytes is allowed in ${_ms} ms CPU, under 3000"
else
  fail "a 40 KB single clause with an escaped quote every 70 bytes is allowed under 3000 ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
fi
_q5k=$(printf '%05000d' 0 | tr 0 Q)
for _case in \
    "a --no-\\verify:$_esc:$_sg $_cm --no-\\verify" \
    "a backslash-newline inside a word:$_esc:$_sg \\"$'\n'"$_cm --no-verify" \
    "a --no-\\verify behind a SOH byte and an escaped quote:$_q5k \\\" "$'\x01'":$_sg $_cm --no-\\verify"; do
  _what="${_case%%:*}"; _rest="${_case#*:}"; _pad="${_rest%%:*}"; _tail="${_rest#*:}"
  cpu_mark _start
  run_hook "$(mk_stdin_payload "$_sg status $_pad $_tail" "$sc")"
  cpu_mark _end
  _ms=$((_end - _start))
  if [[ "$HOOK_CODE" -eq 0 && "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"disables or moves"* && "$_ms" -lt 3000 ]]; then
    pass "a long single clause then a commit with $_what is denied in ${_ms} ms CPU, under 3000"
  else
    fail "a long single clause then a commit with $_what is denied under 3000 ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[$HOOK_OUT]"
  fi
done

# A long clause of many words, behind text an older hook read three times. The
# bound leaves room for a slow runner, as above, and fails a quadratic one. Each
# ends in a refusal, so nothing was cut short.
_again="echo \"#1\"; $_sg -C \"\" status; bash -c 'ls'; "
_short=$(printf '%06000d' 0 | sed 's/0/ab /g')
_glued=''
for ((_i = 0; _i < 3000; _i++)); do _glued+=" refs/x:feat/w$_i>l"; done
git -C "$sc" checkout -q master
for _case in "a 70 KB one-line clause:echo $_blob" "6000 short words after a git:$_sg log $_short" \
  "3000 quoted words:echo $(printf '%03000d' 0 | sed 's/0/"a b" /g')" "3000 redirected words on an add:${_sg} add$_glued"; do
  cpu_mark _start
  LC_ALL=C.UTF-8 run_hook "$(mk_stdin_payload "$_again${_case#*:}; $_sg $_cm -m x" "$sc")"
  cpu_mark _end
  _ms=$((_end - _start))
  if [[ "$HOOK_CODE" -eq 0 && "$HOOK_OUT" == *'"deny"'* && "$HOOK_OUT" == *"Refusing "*" on 'master'"* && "$_ms" -lt "$_long_clause_ms" ]]; then
    pass "${_case%%:*}, then a commit is denied in ${_ms} ms CPU, under ${_long_clause_ms}"
  else
    fail "${_case%%:*}, then a commit is denied under ${_long_clause_ms} ms" "took ${_ms} ms CPU, code=$HOOK_CODE out=[${HOOK_OUT:0:300}]"
  fi
done
git -C "$sc" checkout -q feat/sc
# A sed that fails or stops short while the text is prepared must deny, not leave a
# shorter command behind. (The one in split_clauses is pinned above.)
_shim="$TMP_ROOT/badsed"; mkdir -p "$_shim"
for _s in 'exit 3' 'echo cut short; exit 0'; do
  printf '#!/bin/sh\ncase "$*" in *--message*) %s ;; esac\nexec %s "$@"\n' "$_s" "$(command -v sed)" >"$_shim/sed"
  chmod +x "$_shim/sed"
  HOOK_PATH_PREFIX="$_shim"
  expect_deny "a sed that does '$_s' while the text is prepared denies" "$(mk_payload "$_sg status" "$sc")" "refusing rather than guessing"
  expect_allow "control: the same sed, and a command that names no git" "$(mk_payload "ls" "$sc")"
done
HOOK_PATH_PREFIX=''

# ── the harness side of failing closed: the guard's entry in hooks.json ───
# Every case above is the script's own decision. A guard that cannot start,
# outlasts its timeout, or exits with a code the harness does not expect
# makes no decision at all, and the harness lets the call through unless the
# entry sets onFailure to block (Claude Code 2.1.295; an older CLI ignores
# the key, so the script's own fail-closed paths above still carry it there).
# The budget stays under the timeout, so a deny with a reason comes first.
HOOKS_JSON="$REPO_ROOT/plugins/house/hooks/hooks.json"
_entry=$(jq -c '[(.hooks.PreToolUse[], .hooks.PreSkillShellCommand[]?).hooks[] | select((.command // "") | contains("no-direct-master.sh"))]' "$HOOKS_JSON")
# A skill's inline command reaches the guard only through PreSkillShellCommand
# (#572), and with no matcher, since the guard decides by tool_name.
_skill=$(jq -c '[.hooks.PreSkillShellCommand[]? | select(has("matcher") | not) | .hooks[]
  | select((.command // "") | contains("no-direct-master.sh"))]' "$HOOKS_JSON")
_pre_cmd=$(jq -r '[.hooks.PreToolUse[].hooks[] | select((.command // "") | contains("no-direct-master.sh")) | .command][0] // ""' "$HOOKS_JSON")
if [[ "$(jq -r 'length' <<<"$_skill")" -ge 1 && "$(jq -r --arg c "$_pre_cmd" 'all(.command == $c)' <<<"$_skill")" == true ]]; then
  pass "hooks.json: the guard runs on PreSkillShellCommand, unmatched, with the PreToolUse entry's command"
else
  fail "hooks.json: the guard runs on PreSkillShellCommand" "entries=[$_skill]"
fi
if [[ "$(jq -r 'length' <<<"$_entry")" -ge 1 && "$(jq -r 'all(.onFailure == "block")' <<<"$_entry")" == true ]]; then
  pass "hooks.json: every guard entry blocks when the hook cannot start, times out, or exits unexpectedly"
else
  fail "hooks.json: every guard entry sets onFailure to block" "entries=[$_entry]"
fi
_timeout_ms=$(jq -r 'map(.timeout // 600) | min * 1000' <<<"$_entry")
_budget_ms=$(sed -n 's/^SCAN_BUDGET_MS=\([0-9][0-9]*\)$/\1/p' "$HOOK")
if [[ -n "$_budget_ms" && "$_budget_ms" -lt "$_timeout_ms" ]]; then
  pass "the scan budget (${_budget_ms} ms) stays under the guard's timeout (${_timeout_ms} ms)"
else
  fail "the scan budget stays under the guard's timeout" "budget=[$_budget_ms] timeout_ms=[$_timeout_ms]"
fi

fi
if part_on 2; then
# ── ADR 0029: the floor decides where it is armed, a strict reader where it is not ──
_ci="git $_cm -m x"; _gp="git pu""sh"
if [[ -z "$GIT_NEW_DIR" ]]; then
  skip "arming on the spot, and a floor a merge vouches for" "no git >= 2.28 on this box"
else
  HOOK_PATH_PREFIX="$GIT_NEW_DIR"
  _hp_of() { git -C "$1" config --get "core.hooks""Path" 2>/dev/null || echo unset; }
  _expect_hp() { # <label> <repo> <value>
    local got; got="$(_hp_of "$2")"
    if [[ "$got" == "$3" ]]; then pass "$1"; else fail "$1" "expected core.hooksPath [$3], got [$got]"; fi
  }

  # c) A floor whose core.hooksPath is only unset is armed by the first command
  # that would move a branch, and from then on git itself refuses the commit.
  e="$TMP_ROOT/spot"; new_repo "$e"; adopt "$e"; install_floor "$e" feat/e
  expect_allow "arming on the spot: git status arms nothing" "$(mk_payload "git status" "$e")"
  _expect_hp "arming on the spot: core.hooksPath is still unset after a git status" "$e" unset
  expect_allow "arming on the spot: a commit on master is let through to git" "$(mk_payload "$_ci" "$e")"
  _expect_hp "arming on the spot: core.hooksPath is set by then" "$e" "$(cd "$e" && pwd -P)/.githooks"
  echo x >"$e/new.txt"; git -C "$e" add new.txt
  if _out="$(PATH="$GIT_NEW_DIR:$PATH" git -C "$e" $_cm -m x 2>&1)"; then
    fail "arming on the spot: git refuses the real commit on master" "it went through"
  elif [[ "$_out" == *"needs a PR"* ]]; then
    pass "arming on the spot: git refuses the real commit on master"
  else
    fail "arming on the spot: git refuses the real commit on master" "refused for another reason: $_out"
  fi

  e="$TMP_ROOT/spot-dead"; new_repo "$e"; adopt "$e"; install_floor "$e" feat/e
  git -C "$e" config "core.hooks""Path" "$TMP_ROOT/gone/.githooks"
  git -C "$e" worktree add "$TMP_ROOT/spot-dead-wt" feat/e >/dev/null 2>&1
  expect_allow "arming on the spot: a dead core.hooksPath, from a linked worktree" \
    "$(mk_payload "$_gp origin master" "$TMP_ROOT/spot-dead-wt")"
  _expect_hp "arming on the spot: the main checkout's floor is the one armed" "$e" "$(cd "$e" && pwd -P)/.githooks"

  # Never over another tool's hooks, and not where nothing asks for a floor.
  e="$TMP_ROOT/spot-husky"; new_repo "$e"; adopt "$e"; install_floor "$e"
  mkdir -p "$e/.husky/_"; git -C "$e" config "core.hooks""Path" .husky/_
  expect_deny "not armed over another tool's hooks: a commit on master is refused here" \
    "$(mk_payload "$_ci" "$e")" "Refusing to commit on 'master'" "Where another tool owns core.hooksPath"
  _expect_hp "not armed over another tool's hooks: core.hooksPath is left alone" "$e" .husky/_
  e="$TMP_ROOT/spot-foreign"; new_repo "$e"; adopt "$e"; install_floor "$e"
  printf '#!/bin/sh\nexit 0\n' >"$e/.git/hooks/pre-commit"; chmod +x "$e/.git/hooks/pre-commit"
  expect_deny "not armed over a hook in .git/hooks: a commit on master is refused here" \
    "$(mk_payload "$_ci" "$e")" "Refusing to commit on 'master'"
  _expect_hp "not armed over a hook in .git/hooks" "$e" unset
  for _j in '{"branchPolicy":"direct"}' '{"modules":{"github":{"enabled":false}}}'; do
    e="$TMP_ROOT/spot-off-${#_j}"; new_repo "$e"; adopt "$e" "$_j"; install_floor "$e"
    expect_allow "not armed where house.json is $_j: a commit passes" "$(mk_payload "$_ci" "$e")"
    _expect_hp "not armed where house.json is $_j" "$e" unset
  done
  e="$TMP_ROOT/spot-uncommitted"; new_repo "$e"; adopt "$e"; install_floor "$e"
  printf '\n# edited\n' >>"$e/.githooks/pre-push"
  expect_deny "arming on the spot does not make an edited floor count" \
    "$(mk_payload "$_ci" "$e")" "Refusing to commit on 'master'" "armed but not intact"

  # A path with a space is one word, quoted or escaped, and "repo" is a git verb.
  e="$TMP_ROOT/my repo"; new_repo "$e"; adopt "$e"; install_floor "$e" feat/e
  mkdir -p "$e/.husky"; git -C "$e" config "core.hooks""Path" .husky
  _wt="$TMP_ROOT/my wt"; git -C "$e" worktree add "$_wt" feat/e >/dev/null 2>&1
  _sq="'"
  for _d in "$e" "$_wt"; do
    for _q in "\"$e\"" "$_sq$e$_sq" "${e/my repo/my\\ repo}"; do
      for _s in "git -C $_q $_cm -m x" "cd $_q && $_ci" "git status; cd $_q; $_ci" "git -C $_q merge feat/x"; do
        expect_deny "unarmed, a space in the path, from ${_d##*/}: ${_s//"$TMP_ROOT"/..}" \
          "$(mk_payload "$_s" "$_d")" "on 'master'"
      done
      for _s in "git -C $_q switch -c feat/n" "cd -- $_q && git switch -c feat/n"; do
        expect_deny "a space in the path of the main checkout, from ${_d##*/}: ${_s//"$TMP_ROOT"/..}" \
          "$(mk_payload "$_s" "$_d")" "every peer session"
      done
      expect_allow "a space in the path, from ${_d##*/}: git -C ${_q//"$TMP_ROOT"/..} status" \
        "$(mk_payload "git -C $_q status" "$_d")"
    done
    for _s in "git -C \"$_wt\" $_cm -m x" "cd \"$_wt\" && $_ci"; do
      expect_allow "unarmed, a space in a worktree's path, from ${_d##*/}: ${_s//"$TMP_ROOT"/..}" "$(mk_payload "$_s" "$_d")"
    done
  done
  # Neither the text behind a quote that only looks like a path's, nor a path this
  # cannot read, may hide a command.
  expect_deny "a quote behind -C that opens no path hides no flag" \
    "$(mk_payload "git log \"x -C \" && git $_cm --no-""verify -m \"y\"" "$_wt")" "disables or moves"
  expect_deny "unarmed: a path with a parenthesis is not read, so the verb behind it is unknown" \
    "$(mk_payload "git -C \"$e (1)\" $_cm -m x" "$e")" "cannot tell what it does"

  # b) A floor that differs from the plugin's copy counts once a merge put it on
  # the remote's default branch, and not while only a feature branch holds it.
  e="$TMP_ROOT/vouched"; new_repo "$e"; adopt "$e"; arm_floor "$e"
  printf '\n# another version\n' >>"$e/.githooks/pre-push"
  git -C "$e" -c "core.hooks""Path=/dev/null" $_cm -q -am "another version of the floor"
  expect_deny "a floor of another version, on no remote: unarmed" \
    "$(mk_payload "$_ci" "$e")" "Refusing to commit on 'master'" "differ from the installed"
  _head="$(git -C "$e" rev-parse HEAD)"; _old="$(git -C "$e" rev-parse HEAD~1)"
  git -C "$e" -c "core.hooks""Path=/dev/null" update-ref refs/remotes/origin/topic "$_head"
  expect_deny "a floor of another version, pushed only to a feature branch: unarmed" \
    "$(mk_payload "$_ci" "$e")" "differ from the installed"
  for _ref in main master; do
    git -C "$e" -c "core.hooks""Path=/dev/null" update-ref "refs/remotes/origin/$_ref" "$_head"
    expect_allow "a floor of another version, merged into origin/$_ref: armed" "$(mk_payload "$_ci" "$e")"
    git -C "$e" -c "core.hooks""Path=/dev/null" update-ref "refs/remotes/origin/$_ref" "$_old"
    expect_deny "a floor of another version, origin/$_ref holding the older one: unarmed" \
      "$(mk_payload "$_ci" "$e")" "differ from the installed"
    git -C "$e" -c "core.hooks""Path=/dev/null" update-ref -d "refs/remotes/origin/$_ref"
  done
  git -C "$e" -c "core.hooks""Path=/dev/null" update-ref refs/remotes/origin/trunk "$_head"
  git -C "$e" -c "core.hooks""Path=/dev/null" update-ref refs/remotes/origin/master "$_old"
  git -C "$e" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
  expect_allow "a floor of another version: origin/HEAD names the default branch, before master" "$(mk_payload "$_ci" "$e")"
  git -C "$e" -c "core.hooks""Path=/dev/null" update-ref refs/remotes/origin/trunk "$_old"
  git -C "$e" replace "$_old" "$_head"
  expect_deny "a floor of another version: a replace ref vouches for nothing" "$(mk_payload "$_ci" "$e")" "differ from the installed"
  git -C "$e" replace -d "$_old" >/dev/null
  git -C "$e" -c "core.hooks""Path=/dev/null" update-ref refs/remotes/origin/trunk "$_head"
  printf '\n# and an edit\n' >>"$e/.githooks/pre-push"
  expect_deny "a merged floor with an edit on top is not intact" "$(mk_payload "$_ci" "$e")" "armed but not intact"
  HOOK_PATH_PREFIX=''
fi

# d) The strict reader. Main on master, a linked worktree on a feature branch.
e="$TMP_ROOT/strict"; new_repo "$e"; adopt "$e"; mkdir -p "$e/sub"
_ew="$TMP_ROOT/strict-wt"; git -C "$e" worktree add "$_ew" -b feat/w >/dev/null 2>&1; mkdir -p "$_ew/sub"
_nl=$'\n'
for _s in "cd $_ew && $_ci" "cd $_ew; $_ci" "cd $_ew$_nl$_ci" "  cd $_ew/sub && git add a && $_ci" "cd \"$_ew\" && $_ci" \
  "cd $_ew && $_ci 2>&1 | tail -3" "git -C $_ew $_cm -m x" "git -C $_ew add a && git -C $_ew $_cm -m x"; do
  expect_allow "unarmed, from master, aimed at the worktree: $_s" "$(mk_payload "$_s" "$e")"
done
for _s in "cd $_ew & $_ci" "cd $_ew && ls & $_ci" "cd $_ew || $_ci" "cd $_ew | true; $_ci" "ls; cd $_ew && $_ci" "cd $TMP_ROOT/nosuch; $_ci" \
  "git -C $_ew add a && $_ci" "(cd $_ew && ls); $_ci" "cd $_ew && cd $e && $_ci" "cd sub && $_ci" "cd $_ew && git -C $e $_cm -m x"; do
  expect_deny "unarmed, from master, the main checkout stays in: $_s" "$(mk_payload "$_s" "$e")" "Refusing to commit on 'master'" "run it as its own command"
done
for _s in "cd $e && $_ci" "cd $e; $_ci" "cd $e$_nl$_ci" "git -C $e $_cm -m x" "(cd $e && ls) && $_ci" "x=\$(git -C $e log -1); $_ci" "pushd $e; $_ci"; do
  expect_deny "unarmed, from the worktree, the main checkout is named: $_s" "$(mk_payload "$_s" "$_ew")" "Refusing to commit on 'master'"
done
for _s in "cd \"\$X\" && $_ci" "cd - && $_ci" "cd && $_ci" "popd; $_ci" "cd \"\$X\" && git merge x" "cd \"\$X\" && $_gp origin feat/w" "git -C \"\$X\" merge x"; do
  expect_deny "unarmed, beside a path the hook cannot read: $_s" "$(mk_payload "$_s" "$_ew")" "computed git target" "as its own command"
done
for _s in merge rebase cherry-pick revert am "$_cm-tree"; do
  expect_deny "unarmed: git $_s on master" "$(mk_payload "git $_s x" "$e")" "writes onto a protected branch" "house render --apply"
  expect_deny "unarmed: git $_s after a checkout of master" "$(mk_payload "git checkout master && git $_s x" "$_ew")" "which this command also switches to"
  expect_allow "unarmed: git $_s on a feature branch" "$(mk_payload "git $_s x" "$_ew")"
done
for _s in "git switch master && $_ci" "git checkout -q master; $_ci" "git checkout -B master && $_ci"; do
  expect_deny "unarmed: a commit after $_s" "$(mk_payload "$_s" "$_ew")" "Refusing to commit on 'master'"
done
for _s in "git checkout master -- a && $_ci" "git checkout feat/w && $_ci" "git switch -c feat/z && $_ci" "git checkout -b feat/z master && $_ci"; do
  expect_allow "unarmed: a commit after $_s" "$(mk_payload "$_s" "$_ew")"
done

# A push: flags that take no value, a remote, and literal refspecs.
HOOK_ENV=(HOME="$TMP_ROOT/nohome" XDG_CONFIG_HOME="$TMP_ROOT/nohome/.config" GIT_CONFIG_NOSYSTEM=1)
for _s in '-u origin feat/w' '--set-upstream origin feat/w' '--force-with-lease origin feat/w' '-f origin feat/w' '--force origin feat/w' \
  '--tags origin feat/w' '--follow-tags origin feat/w' '-q origin feat/w' '-v origin feat/w' '-n origin feat/w' '--dry-run origin feat/w' \
  '-d origin feat/old' '--delete origin feat/old' '--porcelain origin feat/w' '--progress origin feat/w' 'origin feat/w feat/z' \
  'origin feat/w:feat/z' 'origin HEAD' 'origin @' 'https://example.com/x.git feat/w' 'git@example.com:x/y.git feat/w' \
  'origin feat/w 2>&1' 'origin feat/w >/dev/null' 'origin feat/w 2>/dev/null' 'origin feat/w &>/dev/null' 'origin feat/w > out.log' \
  'origin feat/w >> ./logs/out.log 2>&1' 'origin feat/w 2>&1 | tail -3' 'origin feat/w && echo ok'; do
  expect_allow "unarmed, the push reader: $_gp $_s" "$(mk_payload "$_gp $_s" "$_ew")"
done
for _s in '' origin '--tags' '--all origin' '--mirror origin' '--prune origin feat/w' '-o x origin feat/w' '--push-option=x origin feat/w' \
  '--force-with-lease=feat/w origin feat/w' '--repo=origin feat/w' '-uf origin feat/w' 'origin $B' 'origin "$(git branch --show-current)"' \
  'origin feat/*' 'origin {feat/w,master}' 'origin feat/w 3>x' 'origin feat/w >x' 'origin feat/w < x' 'origin feat/w # note' \
  'origin master' 'origin HEAD:master' 'origin master:feat/w' 'origin +master' 'origin refs/heads/master' 'origin feat/w heads/main'; do
  expect_deny "unarmed, the push reader: $_gp $_s" "$(mk_payload "$_gp $_s" "$_ew")" "Refusing" "git push -u origin <branch>"
done
expect_deny "unarmed, the push reader: a -c on the push" "$(mk_payload "git -c a.b=c push origin feat/w" "$_ew")" "config on the command line"
expect_deny "unarmed, the push reader: HEAD while another checkout in the set is on master" \
  "$(mk_payload "(cd $e && ls); $_gp origin HEAD" "$_ew")" "from protected branch 'master'"
expect_allow "unarmed, the push reader: HEAD with a destination, from master" "$(mk_payload "$_gp origin HEAD:feat/w" "$e")"
HOOK_ENV=()

# f) A comment goes only as a whole line, and a message value whatever it says.
_body="It names $_gp origin master, git replace a b and git $_cm --no-""verify; see (#1)."
for _s in "# $_body${_nl}git status" "ls$_nl# $_body$_nl# $_body${_nl}git status" "$_ci -m '$_body'" "$_ci -m \"one$_nl$_nl$_body\"" \
  "git $_cm -m \"\$(cat <<'EOF'${_nl}title$_nl$_nl$_body It's one.${_nl}EOF$_nl)\" && $_gp origin feat/w" \
  "git $_cm --message=\"$_body\"" "git $_cm -m \"\$(cat <<EOF${_nl}$_body${_nl}EOF$_nl)\""; do
  expect_allow "unarmed, text that only quotes: $_s" "$(mk_payload "$_s" "$_ew")"
done
for _s in "git $_cm -m \"\$(cat <<EOF${_nl}\$(git replace a b)${_nl}EOF$_nl)\"" "git $_cm -m \"\`git replace a b\`\"" "$_ci; git replace a b # -m 'x'" \
  "git $_cm -m \"\$(cat <<'EOF'${_nl}a${_nl}EOF$_nl)\"; git replace a b" "git $_cm -m 'a' && git replace a b && git $_cm -m 'b'" \
  "echo a \\\\${_nl}git replace a b"; do
  expect_deny "a command beside a message or a comment stays in view: $_s" "$(mk_payload "$_s" "$_ew")" "disables or moves"
done
git -C "$e" worktree remove --force "$_ew" >/dev/null 2>&1

# ── latency: the hook runs on every Bash call, so it has a budget ─────────
# Fixtures of the same shapes the case sections use (armed on a feature
# branch, adopted but unarmed, not adopted), built here so this part stands alone.
a="$TMP_ROOT/lat-armed"; new_repo "$a"; adopt "$a"; lock_floor "$a"
arm_floor "$a" feat/a
git -C "$a" checkout -q feat/a
u="$TMP_ROOT/lat-unarmed"; new_repo "$u"; adopt "$u"
git -C "$u" checkout -q -b feat/u
n="$TMP_ROOT/lat-unadopted"; new_repo "$n"
echo
echo "=== latency (informational; 20 runs each, real payloads carrying hook_event_name) ==="
now_ms() { perl -MTime::HiRes=time -e 'printf "%d", time()*1000' 2>/dev/null || echo 0; }
latency() {
  local label="$1" payload="$2" i start end
  start=$(now_ms)
  for ((i = 0; i < 20; i++)); do printf '%s' "$payload" | bash "$HOOK" >/dev/null; done
  end=$(now_ms)
  if [[ "$start" -eq 0 || "$end" -eq 0 ]]; then
    printf '  %-46s (perl not available for ms timing)\n' "$label"
  else
    printf '  %-46s %s ms per call\n' "$label" "$(( (end - start) / 20 ))"
  fi
}
# Every payload below carries hook_event_name, as a real one does, so each
# line measures the path a real call takes.
mk_real_payload() { mk_payload "$@" | jq -c '. + {hook_event_name: "PreToolUse"}'; }
latency "baseline: a non-git command (early exit)" "$(mk_real_payload 'ls -la' "$a")"
latency "git status, armed fixture" "$(mk_real_payload 'git status' "$a")"
latency "git status, unarmed fixture" "$(mk_real_payload 'git status' "$u")"
latency "git status, not-adopted repo" "$(mk_real_payload 'git status' "$n")"
latency "six clauses, armed fixture" \
  "$(mk_real_payload 'git fetch origin && git status && git diff --stat && git log --oneline -5 && git branch --list && git remote -v' "$a")"
latency "six clauses, unarmed fixture" \
  "$(mk_real_payload 'git fetch origin && git status && git diff --stat && git log --oneline -5 && git branch --list && git remote -v' "$u")"
latency "Edit on an ordinary file (early exit)" "$(mk_real_file_payload Edit "$a/README.md" "$a")"
latency "Edit on a file whose name holds git" "$(mk_real_file_payload Edit "$a/src/gitlab-client.ts" "$a")"
latency "Edit on a floor file (the deny)" "$(mk_real_file_payload Edit "$a/.githooks/pre-push" "$a")"

echo
echo "=== shellcheck (informational; does not gate this suite) ==="
if command -v shellcheck >/dev/null 2>&1; then
  if shellcheck "$HOOK"; then
    echo "  shellcheck: clean"
  else
    echo "  shellcheck: reported findings on the hook (see above); not failing the test run"
  fi
else
  echo "  shellcheck not installed, skipping"
fi
fi

if [[ "$HOUSE_TEST_PART" != all ]]; then
  echo "@@PART $TESTS_TOTAL $TESTS_PASSED $TESTS_FAILED $TESTS_SKIPPED"
  [[ "$TESTS_FAILED" -eq 0 ]] || exit 1
  exit 0
fi

echo
echo "passed: $TESTS_PASSED / $TESTS_TOTAL"
if [[ "$TESTS_SKIPPED" -gt 0 ]]; then
  echo "skipped: $TESTS_SKIPPED group(s), for want of a git version on this box"
fi
if [[ "$TESTS_FAILED" -gt 0 ]]; then
  echo "$TESTS_FAILED case(s) failed."
  exit 1
fi
exit 0
