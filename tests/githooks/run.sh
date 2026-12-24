#!/usr/bin/env bash
# Real-git tests for the vendored git-hook floor:
# plugins/house/modules/github/files/githooks/**.
#
# Every case runs an actual git command in a throwaway repo (mktemp -d) whose
# core.hooksPath points at a copy of the vendored hooks, and asserts on git's
# own exit code and output. Nothing here reimplements the guards' matching:
# what is under test is what git does when the hook says no.
#
# The reference-transaction cases need git 2.28 or newer. On an older git they
# print SKIP and say so, because the hook genuinely does not exist there (ADR
# 0013); CI runs a modern git, so they are enforced somewhere.
#
# Run:  bash tests/githooks/run.sh   (also wired as `npm run test:githooks`)
# The cases run as PARTS processes side by side, output printed in part order;
# HOUSE_TEST_PART=<n> runs one part and HOUSE_TEST_PART=all runs them in order.
#
# Exits non-zero if any case fails.

set -o pipefail

SCRIPT_PATH="${BASH_SOURCE[0]:-$0}"
SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
. "$SCRIPT_DIR/../git-quiet.sh" || exit 1
SRC="$REPO_ROOT/plugins/house/modules/github/files/githooks"
# The arming script and the secrets scaffold render writes beside the guard.
ARM="$REPO_ROOT/plugins/house/hooks/arm-git-hooks.sh"
SECRETS_SCAFFOLD="$REPO_ROOT/plugins/house/templates/pre-commit.d/20-secrets"

if [[ ! -d "$SRC" ]]; then
  echo "FATAL: vendored hooks not found at $SRC" >&2
  exit 1
fi

# The cases below run in parts, each in its own process with its own TMP_ROOT,
# because one serial run is a minute of real git. A part owns the fixtures it
# builds. HOUSE_TEST_PART=<n> runs part n alone, "all" runs every part in order
# in this process, and unset spawns the parts side by side.
PARTS=3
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
    echo "FATAL: the highest part_on gate is $_top but PARTS is $PARTS." >&2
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
  printf 'total %d, passed %d, failed %d, skipped %d\n' "$_total" "$_passed" "$_failed" "$_skipped"
  [[ "$_failed" -eq 0 && "$_bad" -eq 0 ]] || exit 1
  exit 0
fi

TESTS_TOTAL=0
TESTS_PASSED=0
TESTS_FAILED=0
TESTS_SKIPPED=0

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

skip() {
  TESTS_TOTAL=$((TESTS_TOTAL + 1))
  TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
  printf '  SKIP  %s -- %s\n' "$1" "$2"
}

TMP_ROOT=$(mktemp -d)
# shellcheck disable=SC2329 # invoked indirectly via `trap cleanup EXIT` below
cleanup() { chmod -R u+w "$TMP_ROOT" 2>/dev/null; rm -rf "$TMP_ROOT"; }
trap cleanup EXIT

GIT_VERSION=$(git --version | awk '{print $3}')
GIT_MAJOR=${GIT_VERSION%%.*}
GIT_REST=${GIT_VERSION#*.}
GIT_MINOR=${GIT_REST%%.*}
RT_SUPPORTED=0
if [[ "$GIT_MAJOR" -gt 2 ]] || { [[ "$GIT_MAJOR" -eq 2 ]] && [[ "$GIT_MINOR" -ge 28 ]]; }; then
  RT_SUPPORTED=1
fi
# Before 2.51.0 (git 0e358de64, "fetch: use batched reference updates") a fetch
# commits each ref update in its own transaction, so a fetch into master
# arrives before refs/remotes/origin/master and the hook cannot see the proof.
FETCH_BATCHED=0
if [[ "$GIT_MAJOR" -gt 2 ]] || { [[ "$GIT_MAJOR" -eq 2 ]] && [[ "$GIT_MINOR" -ge 51 ]]; }; then
  FETCH_BATCHED=1
fi
RT_WHY="git $GIT_VERSION has no reference-transaction hook (needs 2.28)"

# --- fixture ----------------------------------------------------------------

# install_floor <dir> -- copies the seven vendored files into <dir>/.githooks,
# preserving the .d structure, and makes every one of them executable.
install_floor() {
  local dir="$1" h
  mkdir -p "$dir/.githooks/pre-commit.d" "$dir/.githooks/pre-push.d" \
    "$dir/.githooks/reference-transaction.d"
  for h in pre-commit pre-push reference-transaction house-lib.sh; do
    cp "$SRC/$h" "$dir/.githooks/$h"
  done
  for h in pre-commit pre-push reference-transaction; do
    cp "$SRC/$h.d/10-house-branch" "$dir/.githooks/$h.d/10-house-branch"
  done
  chmod +x "$dir/.githooks/pre-commit" "$dir/.githooks/pre-push" \
    "$dir/.githooks/reference-transaction" "$dir/.githooks/house-lib.sh" \
    "$dir/.githooks"/*.d/10-house-branch
}

arm() { git -C "$1" config core.hooksPath "$1/.githooks"; }
disarm() { git -C "$1" config --unset core.hooksPath 2>/dev/null || true; }

# unguarded <dir> <git args...> -- runs one git command with the floor off, so
# a fixture can be seeded with the state a case needs (an unpushed commit on a
# protected branch, say) without the hooks under test getting a vote.
unguarded() {
  local dir="$1"
  shift
  disarm "$dir"
  git -C "$dir" "$@" >/dev/null 2>&1
  local rc=$?
  arm "$dir"
  return $rc
}

# write_manifest <dir> <policy> [carveOuts-json] -- (re)writes the working-tree
# house.json. Whether that copy has any say is itself under test: the guards
# read the policy from HEAD, so an uncommitted write here must not move them.
#   policy: pr | direct | none (no house.json) | malformed
write_manifest() {
  local dir="$1" policy="$2" carveouts="${3:-[]}"
  case "$policy" in
    none) rm -f "$dir/house.json" ;;
    malformed) printf '{"branchPolicy": "pr",\n' >"$dir/house.json" ;;
    *)
      cat >"$dir/house.json" <<EOF
{
  "branchPolicy": "$policy",
  "protectedBranches": ["master", "main"],
  "carveOuts": $carveouts
}
EOF
      ;;
  esac
}

# init_repo <dir> -- an empty repo on master with the identity every fixture
# needs and nothing else: no manifest, no remote, no floor.
init_repo() {
  local dir="$1"
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" config user.email test@example.com
  git -C "$dir" config user.name "House Floor Test"
  git -C "$dir" config commit.gpgsign false
  git -C "$dir" config advice.detachedHead false
  git -C "$dir" checkout -q -b master
}

# new_adopted_repo <dir> [policy] [carveOuts-json] -- a repo on master with
# house.json, a bare origin that already has master, and the floor armed.
# The seed push happens BEFORE arming, so the remote has master and the
# reference-transaction guard has something to call reachable.
#
# .githooks is COMMITTED, as `house render` leaves it: the dispatchers run only
# the .d files git tracks, so a fixture whose hooks were never added would test
# a repo no adopter has.
#   policy: pr (default) | direct | none (no house.json) | malformed
new_adopted_repo() {
  local dir="$1" policy="${2:-pr}" carveouts="${3:-[]}"
  init_repo "$dir"
  write_manifest "$dir" "$policy" "$carveouts"
  install_floor "$dir"

  echo seed >"$dir/seed.txt"
  mkdir -p "$dir/docs" "$dir/src"
  echo doc >"$dir/docs/seed.md"
  echo code >"$dir/src/seed.js"
  git -C "$dir" add -A
  git -C "$dir" commit -q -m seed

  git init -q --bare "$dir.git"
  # The bare repo's default HEAD may name a branch nobody ever pushes, which
  # would make a clone of it check out nothing.
  git -C "$dir.git" symbolic-ref HEAD refs/heads/master
  git -C "$dir" remote add origin "$dir.git"
  git -C "$dir" push -q origin master
  git -C "$dir" fetch -q origin
  git -C "$dir" branch -q --set-upstream-to=origin/master master 2>/dev/null

  arm "$dir"
}

# clone_of <dir> <clone-dir> [git clone args...] -- a clone of <dir>'s bare
# origin with the identity every fixture needs, and no floor armed.
clone_of() {
  local dir="$1" clone="$2"
  shift 2
  git clone -q "$@" "$dir.git" "$clone"
  git -C "$clone" config user.email test@example.com
  git -C "$clone" config user.name "House Floor Test"
  git -C "$clone" config commit.gpgsign false
}

# advance_remote <dir> <clone-dir> [path] -- lands a commit on origin/master the
# way a merged PR would: through a second clone that never has the floor armed.
advance_remote() {
  local dir="$1" clone="$2" path="${3:-src/remote.js}"
  clone_of "$dir" "$clone"
  echo "from elsewhere" >"$clone/$path"
  git -C "$clone" add -A
  git -C "$clone" commit -q -m "work landed through a PR"
  git -C "$clone" push -q origin master
}

# land_policy <dir> <clone-dir> <policy> -- lands a house.json with <policy> on
# origin/master the way a merged PR would, through a second clone.
land_policy() {
  local dir="$1" clone="$2"
  clone_of "$dir" "$clone"
  write_manifest "$clone" "$3"
  git -C "$clone" add house.json
  git -C "$clone" commit -q -m "branchPolicy $3, merged through a PR"
  git -C "$clone" push -q origin master
}

# cpu_mark <var> -- sets <var> to the CPU milliseconds (user + system) of every
# child this shell has waited for, as tests/hooks/run.sh measures its hook: CPU,
# not wall time, because the parts of this file run side by side.
cpu_mark() {
  local _tu _ts _x _m _cpu=0 _f="$TMP_ROOT/.times" LC_ALL=C
  times >"$_f"
  { read -r _x; read -r _tu _ts; } <"$_f"
  for _x in "$_tu" "$_ts"; do # each "<m>m<s>.<mmm>s"
    _m=${_x%%m*}; _x=${_x#*m}; _x=${_x%s}
    _cpu=$((_cpu + (10#$_m * 60 + 10#${_x%.*}) * 1000 + 10#${_x#*.}))
  done
  printf -v "$1" '%s' "$_cpu"
}

# rt_cpu <dir> <input-file> <var> -- runs the reference-transaction guard
# directly on <input-file>, as git hands it a `prepared` transaction, and sets
# <var> to the CPU milliseconds it took. Fails the run if the hook refuses.
rt_cpu() {
  local dir="$1" input="$2" _a _b
  cpu_mark _a
  (cd "$dir" && HOUSE_GITHOOKS_DIR="$dir/.githooks" \
    bash "$dir/.githooks/reference-transaction.d/10-house-branch" prepared <"$input" >/dev/null 2>&1)
  RUN_CODE=$?
  cpu_mark _b
  printf -v "$3" '%s' "$((_b - _a))"
}

# rt_cpu_least <dir> <input-file> <var> -- one more rt_cpu sample, kept in <var>
# when it is the first or the least so far. Returns the hook's exit code.
rt_cpu_least() {
  local _t=0 # set by rt_cpu through printf -v, which shellcheck cannot follow
  rt_cpu "$1" "$2" _t
  [[ -z "${!3}" || "$_t" -lt "${!3}" ]] && printf -v "$3" '%s' "$_t"
  return "$RUN_CODE"
}

# same_dir <a> <b> -- true when both name the same existing directory.
same_dir() {
  [[ -d "$1" && -d "$2" && "$(cd "$1" && pwd -P)" == "$(cd "$2" && pwd -P)" ]]
}

# stage <dir> <path> <content>
stage() {
  local dir="$1" path="$2"
  mkdir -p "$(dirname "$dir/$path")"
  printf '%s\n' "$3" >"$dir/$path"
  git -C "$dir" add "$path"
}

# --- assertions -------------------------------------------------------------

RUN_OUT=""
RUN_CODE=0

# run_git <dir> <args...>
run_git() {
  local dir="$1"
  shift
  RUN_OUT=$(git -C "$dir" "$@" 2>&1)
  RUN_CODE=$?
}

# expect_ok <label> <dir> <args...>
expect_ok() {
  local label="$1"
  shift
  run_git "$@"
  if [[ "$RUN_CODE" -eq 0 ]]; then
    pass "$label"
  else
    fail "$label" "expected git to succeed, got exit $RUN_CODE: $RUN_OUT"
  fi
}

# expect_refused <label> <substring> <dir> <args...>
expect_refused() {
  local label="$1" want="$2"
  shift 2
  run_git "$@"
  if [[ "$RUN_CODE" -eq 0 ]]; then
    fail "$label" "expected git to be refused, it succeeded: $RUN_OUT"
    return
  fi
  if [[ -n "$want" && "$RUN_OUT" != *"$want"* ]]; then
    fail "$label" "refusal did not mention [$want]: $RUN_OUT"
    return
  fi
  pass "$label"
}

if part_on 1; then
echo "=== house git-hook floor: real-git tests ==="
echo "hooks:  $SRC"
echo "git:    $GIT_VERSION (reference-transaction supported: $([[ $RT_SUPPORTED -eq 1 ]] && echo yes || echo no))"
echo

# --- 1. pre-commit ----------------------------------------------------------
echo "-- pre-commit --"

r="$TMP_ROOT/c01"; new_adopted_repo "$r"
stage "$r" "src/a.js" "one"
expect_refused "commit on master is refused" "needs a PR" "$r" commit -m "on master"

# The same fixture, on a feature branch: the floor has nothing to say.
git -C "$r" checkout -q -b feat/x
expect_ok "commit on feat/x passes" "$r" commit -m "on a feature branch"

# --- 2. carve-outs ----------------------------------------------------------
echo "-- carve-outs --"

r="$TMP_ROOT/c02"; new_adopted_repo "$r" pr '["docs/*"]'
stage "$r" "docs/a.md" "carved out"
expect_ok "carve-out: commit on master touching only docs/ passes" "$r" commit -m "docs only"

stage "$r" "docs/b.md" "carved out"
stage "$r" "src/b.js" "not carved out"
expect_refused "carve-out: one uncarved path refuses the whole commit" "needs a PR" \
  "$r" commit -m "docs and src"

r="$TMP_ROOT/c03"; new_adopted_repo "$r" pr '["docs/*"]'
expect_refused "carve-out: an empty commit on master is refused" "needs a PR" \
  "$r" commit --allow-empty -m "empty"

# --- 3. pre-push ------------------------------------------------------------
echo "-- pre-push --"

r="$TMP_ROOT/c04"; new_adopted_repo "$r"
git -C "$r" checkout -q -b feat/x
stage "$r" "src/f.js" "feature work"
git -C "$r" commit -q -m "feature work"
expect_ok "push a feature branch passes" "$r" push -q origin feat/x
expect_refused "push HEAD:master from a feature branch is refused" "needs a PR" \
  "$r" push origin HEAD:master
expect_refused "push a feature branch onto refs/heads/master is refused" "needs a PR" \
  "$r" push origin feat/x:refs/heads/master
expect_ok "push a glob refspec of feature branches passes" \
  "$r" push origin 'refs/heads/feat/*:refs/heads/feat/*'

# F3: a freshly adopted repo has to be able to publish its protected branch
# once. The remote here has master but no main, so this creates it.
expect_ok "creating a protected branch the remote does not have yet passes" \
  "$r" push -q origin feat/x:refs/heads/main
expect_refused "deleting that protected branch on the remote is still refused" \
  "needs a PR" "$r" push origin --delete main

# A fixture whose master is ahead of the remote, seeded with the floor off:
# with nothing to push git never calls pre-push, so the ahead state is what
# makes these cases real.
r="$TMP_ROOT/c05"; new_adopted_repo "$r"
echo "local only" >"$r/src/local.js"
unguarded "$r" add -A
unguarded "$r" commit -m "unpushed work on master"
expect_refused "push master from master is refused" "needs a PR" "$r" push origin master

git -C "$r" config push.default upstream
expect_refused "a bare push on master (push.default=upstream) is refused" "needs a PR" \
  "$r" push
git -C "$r" config --unset push.default

git -C "$r" config alias.pm "push origin master"
expect_refused "an alias for the push is refused (git expands it before the hook)" \
  "needs a PR" "$r" pm
git -C "$r" config --unset alias.pm

RUN_OUT=$(echo "push origin master" | (cd "$r" && xargs git) 2>&1)
RUN_CODE=$?
if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"needs a PR"* ]]; then
  pass "the push through xargs is refused"
else
  fail "the push through xargs is refused" "exit $RUN_CODE: $RUN_OUT"
fi

expect_refused "deleting master on the remote is refused" "needs a PR" \
  "$r" push origin --delete master

git -C "$r" tag v1.0.0
expect_ok "pushing a tag from master passes" "$r" push -q origin v1.0.0
git -C "$r" tag v1.0.1
expect_ok "push --tags from master passes" "$r" push -q --tags

# --- 4. the --no-verify escape ----------------------------------------------
echo "-- the --no-verify escape --"

if [[ "$RT_SUPPORTED" -eq 1 ]]; then
  skip "--no-verify commits on master, then the push is refused" \
    "git $GIT_VERSION refuses the commit itself in the reference-transaction case below"
else
  r="$TMP_ROOT/c06"; new_adopted_repo "$r"
  stage "$r" "src/skip.js" "bypassed"
  expect_ok "--no-verify skips pre-commit on master (the documented human escape)" \
    "$r" commit --no-verify -m "bypassed"
  expect_refused "the push of that bypassed commit is still refused" "needs a PR" \
    "$r" push origin master
fi

# --- 5. the dispatcher ------------------------------------------------------
echo "-- dispatcher --"

r="$TMP_ROOT/c07"; new_adopted_repo "$r"
git -C "$r" checkout -q -b feat/x
cat >"$r/.githooks/pre-commit.d/50-marker" <<EOF
#!/usr/bin/env bash
printf 'ran\n' >"$r/marker.txt"
exit 0
EOF
chmod -x "$r/.githooks/pre-commit.d/50-marker"
cat >"$r/.githooks/pre-commit.d/90-skipme.disabled" <<EOF
#!/usr/bin/env bash
printf 'ran\n' >"$r/disabled-marker.txt"
exit 0
EOF
chmod +x "$r/.githooks/pre-commit.d/90-skipme.disabled"
# Tracked, because the dispatcher runs only what git has.
git -C "$r" add .githooks/pre-commit.d/50-marker .githooks/pre-commit.d/90-skipme.disabled
stage "$r" "src/d.js" "dispatch"
run_git "$r" commit -m "dispatch"
if [[ "$RUN_CODE" -ne 0 ]]; then
  fail "a non-executable .d hook still runs" "commit failed: $RUN_OUT"
elif [[ ! -f "$r/marker.txt" ]]; then
  fail "a non-executable .d hook still runs" "the hook did not run"
else
  pass "a non-executable .d hook still runs"
fi
if [[ "$RUN_OUT" == *"50-marker"* && "$RUN_OUT" == *"chmod +x"* ]]; then
  pass "the dispatcher warns by name about the non-executable hook"
else
  fail "the dispatcher warns by name about the non-executable hook" "$RUN_OUT"
fi
if [[ -f "$r/disabled-marker.txt" ]]; then
  fail "a .disabled hook is skipped" "it ran anyway"
else
  pass "a .disabled hook is skipped"
fi

cat >"$r/.githooks/pre-commit.d/60-fail" <<'EOF'
#!/usr/bin/env bash
printf 'sixty says no\n' >&2
exit 3
EOF
chmod +x "$r/.githooks/pre-commit.d/60-fail"
git -C "$r" add .githooks/pre-commit.d/60-fail
stage "$r" "src/e.js" "dispatch again"
expect_refused "a .d hook exiting non-zero stops the commit, and its stderr shows" \
  "sixty says no" "$r" commit -m "dispatch again"

# F4: the branch guard runs before anything else in the .d directory. Name
# order alone would let an unmanaged `00-` hook run first, and the first hook
# to run is the one that can delete the guard behind it.
r="$TMP_ROOT/c07b"; new_adopted_repo "$r"
for n in 00-mine 20-after; do
  cat >"$r/.githooks/pre-commit.d/$n" <<EOF
#!/usr/bin/env bash
printf '%s\n' "$n" >>"$r/order.log"
exit 0
EOF
  chmod +x "$r/.githooks/pre-commit.d/$n"
  git -C "$r" add ".githooks/pre-commit.d/$n"
done
stage "$r" "src/o.js" "ordering"
run_git "$r" commit -m "ordering"
if [[ "$RUN_CODE" -eq 0 ]]; then
  fail "the branch guard runs before an unmanaged 00- hook" "the commit succeeded: $RUN_OUT"
elif [[ -e "$r/order.log" ]]; then
  fail "the branch guard runs before an unmanaged 00- hook" \
    "00-mine ran before the guard refused: $(cat "$r/order.log")"
else
  pass "the branch guard runs before an unmanaged 00- hook"
fi

git -C "$r" checkout -q -b feat/x
run_git "$r" commit -m "ordering on a feature branch"
if [[ "$RUN_CODE" -ne 0 ]]; then
  fail "the other .d hooks still run in name order" "commit failed: $RUN_OUT"
elif [[ "$(tr '\n' ' ' <"$r/order.log" 2>/dev/null)" != "00-mine 20-after " ]]; then
  fail "the other .d hooks still run in name order" \
    "order.log was [$(tr '\n' ' ' <"$r/order.log" 2>/dev/null)]"
else
  pass "the other .d hooks still run in name order"
fi

# --- 5b. only tracked .d files run -------------------------------------------
echo "-- tracked .d files --"

# F5: a file dropped into the .d directory that git does not have is a file
# nobody reviewed. It would otherwise run inside every commit and every push,
# and the obvious use is to disarm the floor from behind the guard that has
# just allowed a commit on a feature branch.
r="$TMP_ROOT/c07c"; new_adopted_repo "$r"
git -C "$r" checkout -q -b feat/x
for n in 00-mine 30-ignored 40-tracked; do
  cat >"$r/.githooks/pre-commit.d/$n" <<EOF
#!/usr/bin/env bash
printf 'ran\n' >"$r/$n.ran"
exit 0
EOF
  chmod +x "$r/.githooks/pre-commit.d/$n"
done
printf '.githooks/pre-commit.d/30-ignored\n' >>"$r/.gitignore"
git -C "$r" add .gitignore .githooks/pre-commit.d/40-tracked
git -C "$r" add -f .githooks/pre-commit.d/30-ignored
stage "$r" "src/t.js" "tracked hooks only"
run_git "$r" commit -m "tracked hooks only"
# An untracked and a git-ignored file sit beside a tracked one: the dispatcher
# must refuse the whole commit, naming every offender, and the tracked hook
# must never get the chance to run (and mark success) once one is found.
if [[ "$RUN_CODE" -eq 0 ]]; then
  fail "an untracked or git-ignored .d hook refuses the commit" \
    "the commit succeeded: $RUN_OUT"
else
  pass "an untracked or git-ignored .d hook refuses the commit"
fi
if [[ -f "$r/40-tracked.ran" ]]; then
  fail "a tracked hook does not get to mark success beside a refused one" \
    "it ran anyway"
else
  pass "a tracked hook does not get to mark success beside a refused one"
fi
if [[ -f "$r/00-mine.ran" ]]; then
  fail "an untracked .d hook does not run" "it ran anyway"
elif [[ "$RUN_OUT" != *"00-mine"* || "$RUN_OUT" != *"not tracked"* ]]; then
  fail "an untracked .d hook does not run" "no warning named it: $RUN_OUT"
else
  pass "an untracked .d hook does not run"
fi
# Force-added, so it IS in the index, and still excluded by .gitignore: the
# content of the .d directory has to be content the repo's own rules admit.
if [[ -f "$r/30-ignored.ran" ]]; then
  fail "a git-ignored .d hook does not run" "it ran anyway"
elif [[ "$RUN_OUT" != *"30-ignored"* || "$RUN_OUT" != *"git-ignored"* ]]; then
  fail "a git-ignored .d hook does not run" "no warning named it: $RUN_OUT"
else
  pass "a git-ignored .d hook does not run"
fi

# The same rule in the pre-push dispatcher, because the three dispatchers carry
# a copy each and a copy is where a rule goes missing.
r="$TMP_ROOT/c07e"; new_adopted_repo "$r"
git -C "$r" checkout -q -b feat/x
stage "$r" "src/p.js" "feature work"
git -C "$r" commit -q -m "feature work"
cat >"$r/.githooks/pre-push.d/00-mine" <<EOF
#!/usr/bin/env bash
printf 'ran\n' >"$r/push-hook.ran"
exit 0
EOF
chmod +x "$r/.githooks/pre-push.d/00-mine"
run_git "$r" push origin feat/x
if [[ "$RUN_CODE" -eq 0 ]]; then
  fail "pre-push refuses an untracked .d hook too" "the push succeeded: $RUN_OUT"
elif [[ -f "$r/push-hook.ran" ]]; then
  fail "pre-push refuses an untracked .d hook too" "it ran anyway"
elif [[ "$RUN_OUT" != *"00-mine"* || "$RUN_OUT" != *"not tracked"* ]]; then
  fail "pre-push refuses an untracked .d hook too" "no warning named it: $RUN_OUT"
else
  pass "pre-push refuses an untracked .d hook too"
fi

# A tracked hook whose name is not ASCII must still read as tracked. git quotes
# such a path with octal escapes by default, so the exact-name match missed it,
# and now that a miss refuses, the "commit it" advice would not have fixed it.
r="$TMP_ROOT/c07f"; new_adopted_repo "$r"
git -C "$r" checkout -q -b feat/x
cat >"$r/.githooks/pre-commit.d/30-café" <<EOF
#!/usr/bin/env bash
printf 'ran\n' >"$r/cafe.ran"
exit 0
EOF
chmod +x "$r/.githooks/pre-commit.d/30-café"
git -C "$r" add ".githooks/pre-commit.d/30-café"
stage "$r" "src/u.js" "non-ascii hook name"
run_git "$r" commit -m "non-ascii hook name"
if [[ "$RUN_CODE" -ne 0 ]]; then
  fail "a tracked .d hook with a non-ASCII name runs" "commit failed: $RUN_OUT"
elif [[ ! -f "$r/cafe.ran" ]]; then
  fail "a tracked .d hook with a non-ASCII name runs" "it did not run"
else
  pass "a tracked .d hook with a non-ASCII name runs"
fi

# The managed guard is exempt from that test on purpose. `git rm --cached` on
# it must not be a way to switch the floor off; whether the guard is still the
# file house rendered is .house/lock.json's question, not the dispatcher's.
r="$TMP_ROOT/c07d"; new_adopted_repo "$r"
git -C "$r" rm -r -q --cached .githooks >/dev/null 2>&1
stage "$r" "src/g.js" "guard untracked"
expect_refused "the managed guard runs even when .githooks is untracked" \
  "house pre-commit" "$r" commit -m "guard untracked"

# --- 6. manifest handling ---------------------------------------------------
echo "-- manifest --"

r="$TMP_ROOT/c08"; new_adopted_repo "$r" none
stage "$r" "src/a.js" "no manifest"
expect_ok "no house.json: a commit on master passes (fail open)" "$r" commit -m "no manifest"

r="$TMP_ROOT/c09"; new_adopted_repo "$r" direct
stage "$r" "src/a.js" "direct policy"
expect_ok "branchPolicy direct: a commit on master passes" "$r" commit -m "direct"

r="$TMP_ROOT/c10"; new_adopted_repo "$r" malformed
stage "$r" "src/a.js" "malformed manifest"
expect_refused "malformed house.json: a commit on master is refused, naming the file" \
  "house.json" "$r" commit -m "malformed"

# --- 7. no jq, no node ------------------------------------------------------
echo "-- json readers --"

# make_path_dir <dir> <tool...> -- a PATH holding only the named tools, as
# symlinks, so a case can take jq or node away from the hooks.
make_path_dir() {
  local dir="$1" t src
  shift
  mkdir -p "$dir"
  for t in "$@"; do
    src=$(command -v "$t" 2>/dev/null) || continue
    ln -sf "$src" "$dir/$t"
  done
}

BASE_TOOLS=(env bash sh git cat sed grep awk dirname basename ls rm mv cp mkdir
  chmod printf sort tr wc head tail uname expr date diff true false find xargs)

if command -v node >/dev/null 2>&1; then
  r="$TMP_ROOT/c11"; new_adopted_repo "$r"
  make_path_dir "$TMP_ROOT/bin-node" "${BASE_TOOLS[@]}" node
  stage "$r" "src/a.js" "node only"
  RUN_OUT=$(cd "$r" && env PATH="$TMP_ROOT/bin-node" git commit -m "node only" 2>&1)
  RUN_CODE=$?
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"needs a PR"* ]]; then
    pass "jq absent, node present: the floor still enforces"
  else
    fail "jq absent, node present: the floor still enforces" "exit $RUN_CODE: $RUN_OUT"
  fi
else
  skip "jq absent, node present: the floor still enforces" "node is not on PATH"
fi

r="$TMP_ROOT/c12"; new_adopted_repo "$r"
make_path_dir "$TMP_ROOT/bin-bare" "${BASE_TOOLS[@]}"
stage "$r" "src/a.js" "no reader"
RUN_OUT=$(cd "$r" && env PATH="$TMP_ROOT/bin-bare" git commit -m "no reader" 2>&1)
RUN_CODE=$?
if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"neither jq nor node"* ]]; then
  pass "neither jq nor node: the floor refuses and names the fix"
else
  fail "neither jq nor node: the floor refuses and names the fix" "exit $RUN_CODE: $RUN_OUT"
fi
# A narrower PATH than the user's shell (Claude Code's worktree creation runs
# git that way from 2.1.326) is a likely way to land here with jq installed,
# so the refusal prints the PATH it saw.
if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"ran with PATH="*"$TMP_ROOT/bin-bare;"* ]]; then
  pass "neither jq nor node: the refusal prints the PATH the hook saw"
else
  fail "neither jq nor node: the refusal prints the PATH the hook saw" "exit $RUN_CODE: $RUN_OUT"
fi

# The same refusal from the reference-transaction half, which is the one a
# new worktree branch reaches: a worktree add under a PATH with no reader
# fails and leaves no branch behind.
if [[ "$RT_SUPPORTED" -eq 1 ]]; then
  r="$TMP_ROOT/c12b"; new_adopted_repo "$r"
  RUN_OUT=$(cd "$r" && env PATH="$TMP_ROOT/bin-bare" git worktree add -b feat-no-reader "$TMP_ROOT/c12b-wt" 2>&1)
  RUN_CODE=$?
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"ran with PATH="* ]] &&
    ! git -C "$r" rev-parse --verify --quiet refs/heads/feat-no-reader >/dev/null; then
    pass "neither jq nor node: a worktree add on a new branch is refused, naming the PATH"
  else
    fail "neither jq nor node: a worktree add on a new branch is refused, naming the PATH" "exit $RUN_CODE: $RUN_OUT"
  fi
else
  skip "neither jq nor node: a worktree add on a new branch is refused, naming the PATH" "git is older than 2.28"
fi

fi
if part_on 2; then
# --- 8. reference-transaction ------------------------------------------------
echo "-- reference-transaction --"

if [[ "$RT_SUPPORTED" -ne 1 ]]; then
  for label in \
    "a merge commit on master is refused" \
    "commit --amend --no-verify on master is refused" \
    "a cherry-pick onto master is refused" \
    "reset --hard origin/master is allowed" \
    "a fast-forward pull on master is allowed" \
    "a fetch is allowed" \
    "deleting the local master branch is allowed" \
    "update-ref moving master to an unpublished commit is refused" \
    "branch -f master origin/master is allowed" \
    "pack-refs --all with master ahead of the remote is allowed" \
    "reset --hard HEAD with master ahead of the remote is allowed" \
    "stash push with master ahead of the remote is allowed" \
    "gc packs refs with master ahead of the remote" \
    "branch -f master master, a no-op force update, is allowed" \
    "worktree add on a protected branch ahead of the remote is allowed" \
    "fetch origin master:master is allowed and moves master" \
    "a replace ref cannot make an unpublished commit look published"
  do
    skip "$label" "$RT_WHY"
  done
else
  # A merge commit on master is local work the remote has never seen.
  r="$TMP_ROOT/c13"; new_adopted_repo "$r"
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/m.js" "merge me"
  git -C "$r" commit -q -m "merge me"
  git -C "$r" checkout -q master
  expect_refused "a merge commit on master is refused" "no remote has" \
    "$r" merge --no-ff -m "merge feat/x" feat/x
  git -C "$r" merge --abort 2>/dev/null

  # --no-verify skips pre-commit; it does not skip the ref transaction.
  r="$TMP_ROOT/c14"; new_adopted_repo "$r"
  expect_refused "commit --amend --no-verify on master is refused" "no remote has" \
    "$r" commit --amend --no-verify -m "amended seed"

  r="$TMP_ROOT/c15"; new_adopted_repo "$r"
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/p.js" "pick me"
  git -C "$r" commit -q -m "pick me"
  pick=$(git -C "$r" rev-parse HEAD)
  git -C "$r" checkout -q master
  expect_refused "a cherry-pick onto master is refused" "no remote has" \
    "$r" cherry-pick "$pick"
  git -C "$r" cherry-pick --abort 2>/dev/null

  # Landing master back on what the remote has is always allowed.
  r="$TMP_ROOT/c16"; new_adopted_repo "$r"
  echo "local only" >"$r/src/local.js"
  unguarded "$r" add -A
  unguarded "$r" commit -m "unpushed work on master"
  expect_ok "reset --hard origin/master is allowed" "$r" reset --hard origin/master

  # A fast-forward pull: the remote moved first, so the new tip is reachable
  # from origin/master by the time refs/heads/master is updated.
  r="$TMP_ROOT/c17"; new_adopted_repo "$r"
  advance_remote "$r" "$TMP_ROOT/c17-clone"
  expect_ok "a fetch is allowed" "$r" fetch -q origin
  run_git "$r" pull -q --ff-only
  if [[ "$RUN_CODE" -ne 0 ]]; then
    fail "a fast-forward pull on master is allowed" "exit $RUN_CODE: $RUN_OUT"
  elif [[ ! -f "$r/src/remote.js" ]]; then
    # Guards against a vacuous pass: with nothing to pull, `pull --ff-only`
    # exits 0 without ever moving refs/heads/master.
    fail "a fast-forward pull on master is allowed" "the pull moved nothing"
  else
    pass "a fast-forward pull on master is allowed"
  fi

  r="$TMP_ROOT/c18"; new_adopted_repo "$r"
  git -C "$r" checkout -q -b feat/x
  expect_ok "deleting the local master branch is allowed" "$r" branch -D master

  r="$TMP_ROOT/c19"; new_adopted_repo "$r"
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/u.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  unpublished=$(git -C "$r" rev-parse HEAD)
  expect_refused "update-ref moving master to an unpublished commit is refused" \
    "no remote has" "$r" update-ref refs/heads/master "$unpublished"
  expect_ok "branch -f master origin/master is allowed" \
    "$r" branch -f master origin/master

  # F1: a transaction that does not MOVE the protected branch is not this
  # guard's business, however far ahead of the remote that branch is. git
  # rewrites a ref to its own value all the time (pack-refs, gc, reset to the
  # current tip, stash, worktree add, a no-op `branch -f`), and refusing those
  # broke plumbing that has nothing to do with the branch policy.
  r="$TMP_ROOT/c21"; new_adopted_repo "$r"
  echo "local only" >"$r/src/local.js"
  unguarded "$r" add -A
  unguarded "$r" commit -m "unpushed work on master"
  expect_ok "pack-refs --all with master ahead of the remote is allowed" \
    "$r" pack-refs --all
  expect_ok "reset --hard HEAD with master ahead of the remote is allowed" \
    "$r" reset --hard HEAD
  echo "dirty" >>"$r/src/seed.js"
  expect_ok "stash push with master ahead of the remote is allowed" \
    "$r" stash push -m "work in progress"
  # gc exits 0 even when its pack-refs transaction is aborted, so the exit code
  # alone would pass vacuously; the refusal text is the real assertion.
  run_git "$r" gc --quiet
  if [[ "$RUN_CODE" -eq 0 && "$RUN_OUT" != *"house reference-transaction"* ]]; then
    pass "gc packs refs with master ahead of the remote"
  else
    fail "gc packs refs with master ahead of the remote" "exit $RUN_CODE: $RUN_OUT"
  fi

  r="$TMP_ROOT/c22"; new_adopted_repo "$r"
  echo "local only" >"$r/src/local.js"
  unguarded "$r" add -A
  unguarded "$r" commit -m "unpushed work on master"
  git -C "$r" checkout -q -b feat/x
  expect_ok "branch -f master master, a no-op force update, is allowed" \
    "$r" branch -f master master
  expect_ok "worktree add on a protected branch ahead of the remote is allowed" \
    "$r" worktree add -q "$TMP_ROOT/c22-wt" master

  # F2: the same transaction publishes the remote-tracking ref, so the remote
  # does have this commit. `git fetch origin master:master` is the shape.
  r="$TMP_ROOT/c23"; new_adopted_repo "$r"
  advance_remote "$r" "$TMP_ROOT/c23-clone"
  landed=$(git -C "$TMP_ROOT/c23-clone" rev-parse HEAD)
  git -C "$r" checkout -q -b feat/x
  if [[ "$FETCH_BATCHED" -eq 1 ]]; then
    run_git "$r" fetch origin master:master
    if [[ "$RUN_CODE" -ne 0 ]]; then
      fail "fetch origin master:master is allowed and moves master" "exit $RUN_CODE: $RUN_OUT"
    elif [[ "$(git -C "$r" rev-parse master)" != "$landed" ]]; then
      fail "fetch origin master:master is allowed and moves master" "master did not move"
    else
      pass "fetch origin master:master is allowed and moves master"
    fi
  else
    before=$(git -C "$r" rev-parse master)
    run_git "$r" fetch origin master:master
    if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"house reference-transaction"* \
      && "$(git -C "$r" rev-parse master)" == "$before" ]]; then
      pass "fetch origin master:master is refused and master stays put on git before 2.51"
    else
      fail "fetch origin master:master is refused and master stays put on git before 2.51" "exit $RUN_CODE: $RUN_OUT"
    fi
    run_git "$r" fetch --atomic origin master:master
    if [[ "$RUN_CODE" -ne 0 ]]; then
      fail "fetch --atomic origin master:master is allowed and moves master" "exit $RUN_CODE: $RUN_OUT"
    elif [[ "$(git -C "$r" rev-parse master)" != "$landed" ]]; then
      fail "fetch --atomic origin master:master is allowed and moves master" "master did not move"
    else
      pass "fetch --atomic origin master:master is allowed and moves master"
    fi
  fi

  # The same replace trick aimed at the reachability test instead of at the
  # manifest. Replacement swaps what an object reads as, so the way to forge
  # reachability is to make refs/remotes/origin/master READ as a commit whose
  # parent is the unpublished one: the walk then finds it and
  # `merge-base --is-ancestor` answers yes about work no remote has.
  r="$TMP_ROOT/c32"; new_adopted_repo "$r"
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/u.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  unpublished=$(git -C "$r" rev-parse HEAD)
  stage "$r" "src/u2.js" "child of the unpublished commit"
  git -C "$r" commit -q -m "child"
  git -C "$r" replace -f "$(git -C "$r" rev-parse origin/master)" HEAD
  expect_refused "a replace ref cannot make an unpublished commit look published" \
    "no remote has" "$r" update-ref refs/heads/master "$unpublished"
fi

# --- #967: where core.ignorecase is true, two spellings are one ref ---------
# The guards are fed on stdin, so no case needs a case-folding filesystem.
echo "-- core.ignorecase (#967) --"
r="$TMP_ROOT/c967"; new_adopted_repo "$r"
advance_remote "$r" "$TMP_ROOT/c967-clone"
git -C "$r" fetch -q origin
published=$(git -C "$r" rev-parse origin/master)
base=$(git -C "$r" rev-parse master)
git -C "$r" checkout -q -b feat/x
stage "$r" "src/ic.js" "unpublished"
git -C "$r" commit -q -m "unpublished"
unpublished=$(git -C "$r" rev-parse HEAD)

# feed <hook-file> <arg> <stdin-line> -- one guard, run as git runs it.
feed() {
  RUN_OUT=$(cd "$r" && printf '%s\n' "$3" | bash ".githooks/$1" "$2" 2>&1)
  RUN_CODE=$?
}
# expect_exit <label> <code> <substring>
expect_exit() {
  if [[ "$RUN_CODE" -eq "$2" && "$RUN_OUT" == *"$3"* ]]; then
    pass "$1"
  else
    fail "$1" "expected exit $2 naming '$3', got exit $RUN_CODE: $RUN_OUT"
  fi
}
zero=0000000000000000000000000000000000000000
rt=reference-transaction.d/10-house-branch

git -C "$r" config --unset core.ignorecase 2>/dev/null
feed "$rt" prepared "$zero $unpublished refs/heads/MASTER"
expect_exit "c967: with core.ignorecase unset, MASTER is its own new branch" 0 ""
git -C "$r" config core.ignorecase false
feed "$rt" prepared "$zero $unpublished refs/heads/MASTER"
expect_exit "c967: with core.ignorecase false, MASTER is its own new branch" 0 ""

git -C "$r" config core.ignorecase true
feed "$rt" prepared "$zero $unpublished refs/heads/MASTER"
expect_exit "c967: moving MASTER to an unpublished commit moves master and is refused" \
  1 "refs/heads/MASTER -> $unpublished"
feed "$rt" prepared "$zero $published refs/heads/Master"
expect_exit "c967: moving Master to the commit origin/master has passes" 0 ""
feed "$rt" prepared "$zero $base refs/heads/Master"
expect_exit "c967: writing Master at master's own commit moves nothing" 0 ""
feed "$rt" prepared "$zero $unpublished refs/heads/Feat/New"
expect_exit "c967: an unprotected name in another case still passes" 0 ""

# A checkout of MASTER on a folding filesystem leaves HEAD spelled that way.
git -C "$r" symbolic-ref HEAD refs/heads/MASTER
feed pre-commit.d/10-house-branch "" ""
expect_exit "c967: pre-commit refuses a commit with HEAD spelled MASTER" 1 "needs a PR"
feed pre-push.d/10-house-branch origin "refs/heads/feat/x $unpublished refs/heads/MASTER $base"
expect_exit "c967: pre-push refuses an update of MASTER" 1 "refs/heads/MASTER"

git -C "$r" config core.ignorecase false
feed pre-commit.d/10-house-branch "" ""
expect_exit "c967: with core.ignorecase false, pre-commit leaves MASTER alone" 0 ""
feed pre-push.d/10-house-branch origin "refs/heads/feat/x $unpublished refs/heads/MASTER $base"
expect_exit "c967: with core.ignorecase false, pre-push leaves MASTER alone" 0 ""

# #982: the proof that a remote has the commit is read without case too. While
# core.ignorecase is false, MASTER on a remote says nothing about master.
git -C "$r" symbolic-ref HEAD refs/heads/feat/x
feed "$rt" prepared "$zero $unpublished refs/heads/master
$zero $unpublished refs/remotes/origin/MASTER"
expect_exit "c982: with core.ignorecase false, a fetch of MASTER does not publish master" 1 "no remote has"
git -C "$r" update-ref refs/remotes/other/MASTER "$unpublished"
feed "$rt" prepared "$zero $unpublished refs/heads/master"
expect_exit "c982: with core.ignorecase false, other/MASTER does not publish master" 1 "no remote has"
git -C "$r" update-ref -d refs/remotes/other/MASTER

unguarded "$r" branch -M master MASTER
git -C "$r" config core.ignorecase true
if [[ "$(git -C "$r" for-each-ref --format='%(refname)' --ignore-case refs/heads/master)" == refs/heads/MASTER ]]; then
  pass "c982: the fixture lists MASTER and no master"
else
  fail "c982: the fixture lists MASTER and no master" "$(git -C "$r" for-each-ref refs/heads/)"
fi
feed "$rt" prepared "$zero $published refs/heads/MASTER"
expect_exit "c982: with only MASTER listed, a fast-forward to origin/master passes" 0 ""
feed "$rt" prepared "$zero $unpublished refs/heads/MASTER"
expect_exit "c982: with only MASTER listed, an unpublished commit is refused" 1 "no remote has"
feed "$rt" prepared "$zero $unpublished refs/heads/MASTER
$zero $unpublished refs/remotes/origin/master"
expect_exit "c982: a fetch that publishes origin/master in the same transaction moves MASTER" 0 ""
feed "$rt" prepared "$zero $unpublished refs/heads/MASTER
$zero $published refs/remotes/origin/master"
expect_exit "c982: a fetch that publishes another commit does not vouch for this one" 1 "no remote has"

# --- 8b. reference-transaction: a moved ref's unreadable manifest, and cost ---
echo "-- reference-transaction: fallback and cost (ADR 0027) --"

if [[ "$RT_SUPPORTED" -eq 1 ]]; then
  # A moved branch whose own house.json cannot be read is judged by HEAD's
  # reading, as before ADR 0027: from a readable HEAD, moving an unprotected
  # branch is allowed. Only an unreadable HEAD refuses every branch move.
  r="$TMP_ROOT/c46"; new_adopted_repo "$r" pr
  git -C "$r" checkout -q -b feat/bad
  write_manifest "$r" malformed
  unguarded "$r" add house.json
  unguarded "$r" commit -m "an unreadable manifest on a feature branch"
  # Leaving an unreadable HEAD is itself a branch-moving transaction the floor
  # refuses, so the fixture moves with the floor off.
  unguarded "$r" checkout -q -f master
  expect_ok "c46: from a readable HEAD, an unprotected branch with an unreadable house.json moves" \
    "$r" branch -f feat/bad master
  git -C "$r" checkout -q -b feat/bad2
  write_manifest "$r" malformed
  unguarded "$r" add house.json
  unguarded "$r" commit -m "another unreadable manifest"
  unguarded "$r" branch -q feat/other master
  expect_refused "c46: from an unreadable HEAD, every branch move is still refused" \
    "house.json" "$r" branch -f feat/other feat/bad2

  # HEAD may add protected names, never loosen the policy. A long-lived
  # `release` whose tip predates the commit that protected it is protected
  # all the same when HEAD's house.json lists it.
  r="$TMP_ROOT/c49"; new_adopted_repo "$r" pr
  git -C "$r" branch -q release master
  git -C "$r" checkout -q -b feat/x
  printf '{"branchPolicy": "pr", "protectedBranches": ["main", "release"], "carveOuts": []}\n' >"$r/house.json"
  git -C "$r" add house.json
  git -C "$r" commit -q -m "protect release"
  expect_refused "c49: a branch only HEAD's house.json protects cannot move onto a commit no remote has" \
    "no remote has" "$r" branch -f release feat/x
  # The c33 shape: HEAD commits `direct` and lists release, the ref's own
  # commit says `pr` and lists it too, and its policy still governs.
  r="$TMP_ROOT/c49b"; new_adopted_repo "$r" pr
  git -C "$r" checkout -q -b feat/p
  printf '{"branchPolicy": "pr", "protectedBranches": ["main", "release"], "carveOuts": []}\n' >"$r/house.json"
  git -C "$r" add house.json
  git -C "$r" commit -q -m "protect release"
  git -C "$r" branch -q release feat/p
  git -C "$r" checkout -q -b feat/d master
  printf '{"branchPolicy": "direct", "protectedBranches": ["main", "release"], "carveOuts": []}\n' >"$r/house.json"
  git -C "$r" add house.json
  git -C "$r" commit -q -m "direct on a feature branch"
  expect_refused "c49: a direct HEAD does not loosen a branch whose own commit says pr and lists it" \
    "no remote has" "$r" branch -f release feat/d

  # A moved ref whose own house.json exists and cannot be read is judged by
  # the strict default (pr, master, main and HEAD's names), never by HEAD's
  # policy, which the committer controls. Only a missing manifest falls to
  # HEAD's reading. c46's first case stays the control: an unprotected branch
  # with an unreadable manifest still moves. The fixtures move with the floor
  # off, since leaving or making an unreadable HEAD is itself refused.
  r="$TMP_ROOT/c50"; new_adopted_repo "$r" pr
  write_manifest "$r" malformed
  unguarded "$r" add house.json
  unguarded "$r" commit -m "an unreadable manifest on master"
  unguarded "$r" checkout -q -b feat/d
  write_manifest "$r" direct
  unguarded "$r" add house.json
  unguarded "$r" commit -m "direct on a feature branch"
  expect_refused "c50: a direct HEAD cannot move a protected branch whose own house.json is unreadable" \
    "no remote has" "$r" branch -f master feat/d
  r="$TMP_ROOT/c50b"; new_adopted_repo "$r" pr
  unguarded "$r" checkout -q -b release
  write_manifest "$r" malformed
  unguarded "$r" add house.json
  unguarded "$r" commit -m "an unreadable manifest on release"
  unguarded "$r" checkout -q -f -b feat/x master
  printf '{"branchPolicy": "pr", "protectedBranches": ["main", "release"], "carveOuts": []}\n' >"$r/house.json"
  git -C "$r" add house.json
  git -C "$r" commit -q -m "protect release"
  expect_refused "c50: a branch only HEAD protects, with an unreadable house.json of its own, cannot move" \
    "no remote has" "$r" branch -f release feat/x

  # One transaction moving two branches whose tips carry different manifests:
  # each line is decided by its own branch's reading, never by the line read
  # before it. rel's tip says pr and protects rel and x1; x1's tip says
  # direct. So rel is refused and x1 is not, in either input order, and a hook
  # that reused one reading for both lines gets one of them wrong.
  r="$TMP_ROOT/c55"; new_adopted_repo "$r" pr
  for b in rel x1; do
    git -C "$r" checkout -q -b "$b" master
    if [[ "$b" == rel ]]; then
      printf '{"branchPolicy": "pr", "protectedBranches": ["main", "rel", "x1"], "carveOuts": []}\n' >"$r/house.json"
    else
      printf '{"branchPolicy": "direct", "protectedBranches": ["main", "rel", "x1"], "carveOuts": []}\n' >"$r/house.json"
    fi
    unguarded "$r" add house.json
    unguarded "$r" commit -m "$b manifest"
  done
  unguarded "$r" checkout -q master
  unguarded "$r" checkout -q -b feat/x
  stage "$r" "src/x.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  onto=$(git -C "$r" rev-parse HEAD)
  printf 'update refs/heads/rel %s\nupdate refs/heads/x1 %s\n' "$onto" "$onto" >"$TMP_ROOT/c55.fwd"
  printf 'update refs/heads/x1 %s\nupdate refs/heads/rel %s\n' "$onto" "$onto" >"$TMP_ROOT/c55.rev"
  for order in fwd rev; do
    label="c55: a two-branch transaction ($order order) refuses rel by its own manifest and not x1 by its own"
    run_git "$r" update-ref --stdin <"$TMP_ROOT/c55.$order"
    if [[ "$RUN_CODE" -eq 0 ]]; then
      fail "$label" "expected git to be refused, it succeeded: $RUN_OUT"
    elif [[ "$RUN_OUT" != *"refs/heads/rel ->"* ]]; then
      fail "$label" "the refusal did not name rel: $RUN_OUT"
    elif [[ "$RUN_OUT" == *"refs/heads/x1 ->"* ]]; then
      fail "$label" "the refusal named x1, whose own manifest says direct: $RUN_OUT"
    else
      pass "$label"
    fi
  done

  # A line the hook never decided is a line it never refused, so a `sort`
  # that fails must refuse the move, not allow it. Here sort exits 1 and the
  # moved branch is unprotected, which a working hook allows.
  r="$TMP_ROOT/c56"; new_adopted_repo "$r" pr
  git -C "$r" branch -q feat/y master
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/x.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  mkdir -p "$TMP_ROOT/c56-bin"
  printf '#!/bin/sh\nexit 1\n' >"$TMP_ROOT/c56-bin/sort"
  chmod +x "$TMP_ROOT/c56-bin/sort"
  expect_ok "c56: with a working sort, the unprotected move is allowed" \
    "$r" branch -f feat/y feat/x
  unguarded "$r" branch -f feat/y master
  PATH="$TMP_ROOT/c56-bin:$PATH" expect_refused "c56: with a sort that fails, the hook refuses rather than leave the move undecided" \
    "refusing rather than guessing" "$r" branch -f feat/y feat/x

  # Refusals print in the transaction's order, though the lines are decided in
  # the order of their manifests' blob ids. Two branches with different
  # manifests are both refused, in both input orders, so a hook that printed in
  # the order it decided gets one of the two wrong whichever id sorts first.
  r="$TMP_ROOT/c57"; new_adopted_repo "$r" pr
  for b in p1 p2; do
    git -C "$r" checkout -q -b "$b" master
    printf '{"branchPolicy": "pr", "protectedBranches": ["main", "%s"], "carveOuts": []}\n' "$b" >"$r/house.json"
    git -C "$r" add house.json
    git -C "$r" commit -q -m "$b manifest"
  done
  git -C "$r" checkout -q -b feat/x master
  stage "$r" "src/x.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  onto=$(git -C "$r" rev-parse HEAD)
  for order in "p1 p2" "p2 p1"; do
    label="c57: refusals print in the transaction's order ($order)"
    for b in $order; do printf 'update refs/heads/%s %s\n' "$b" "$onto"; done >"$TMP_ROOT/c57.in"
    run_git "$r" update-ref --stdin <"$TMP_ROOT/c57.in"
    printed=$(printf '%s\n' "$RUN_OUT" | sed -n 's,^  refs/heads/\([^ ]*\) -> .*,\1,p' | tr '\n' ' ')
    if [[ "$RUN_CODE" -eq 0 ]]; then
      fail "$label" "expected git to be refused, it succeeded: $RUN_OUT"
    elif [[ "$printed" != "$order " ]]; then
      fail "$label" "the refusals named: $printed"
    else
      pass "$label"
    fi
  done

  # A blobless partial clone, offline: a manifest git can name and cannot read
  # is unreadable, not absent, so it gets the strict default and never HEAD's
  # reading. HEAD is dev, whose house.json says `direct`; master's says `pr`
  # and its blob was never fetched.
  r="$TMP_ROOT/c58"; new_adopted_repo "$r" pr
  git -C "$r" checkout -q -b rel
  printf '{"branchPolicy": "pr", "protectedBranches": ["main", "rel"], "carveOuts": []}\n' >"$r/house.json"
  git -C "$r" add house.json
  git -C "$r" commit -q -m "protect rel"
  git -C "$r" checkout -q -b dev master
  write_manifest "$r" direct
  git -C "$r" add house.json
  git -C "$r" commit -q -m "direct on dev"
  git -C "$r" push -q origin rel dev
  git -C "$r.git" config uploadpack.allowFilter true
  partial="$TMP_ROOT/c58-partial"
  git clone -q --filter=blob:none -b dev "file://$r.git" "$partial" 2>/dev/null
  git -C "$partial" config user.email test@example.com
  git -C "$partial" config user.name "House Floor Test"
  git -C "$partial" config commit.gpgsign false
  for b in master rel; do git -C "$partial" branch -q --no-track "$b" "origin/$b"; done
  git -C "$partial" cat-file blob rel:house.json >/dev/null 2>&1 # fetched, so local
  stage "$partial" "src/x.js" "unpublished"
  git -C "$partial" commit -q -m "unpublished"
  bare="$TMP_ROOT/c58-bare"
  git clone -q --no-checkout --filter=blob:none "file://$r.git" "$bare" 2>/dev/null
  git -C "$bare" config user.email test@example.com
  git -C "$bare" config user.name "House Floor Test"
  git -C "$bare" config commit.gpgsign false
  install_floor "$bare"
  # A treeless clone holds neither master's house.json nor the tree naming it.
  # Its HEAD is `direct` on dev, and has no house.json on bare-dev.
  treeless="$TMP_ROOT/c58-treeless"
  git clone -q --filter=tree:0 -b dev "file://$r.git" "$treeless" 2>/dev/null
  git -C "$treeless" config user.email test@example.com
  git -C "$treeless" config user.name "House Floor Test"
  git -C "$treeless" config commit.gpgsign false
  git -C "$treeless" branch -q --no-track master origin/master
  stage "$treeless" "src/x.js" "unpublished"
  git -C "$treeless" commit -q -m "unpublished"
  git -C "$treeless" checkout -q -b bare-dev
  git -C "$treeless" rm -q house.json
  git -C "$treeless" commit -q -m "no house.json"
  git -C "$treeless" checkout -q dev
  arm "$partial"
  arm "$bare"
  arm "$treeless"
  # A second remote that is still there, holding the same branches.
  cp -R "$r.git" "$TMP_ROOT/c58-other.git"
  mv "$r.git" "$TMP_ROOT/c58-gone.git"
  if git -C "$partial" cat-file -e master:house.json 2>/dev/null; then
    fail "c58: fixture" "master's house.json is readable offline, so nothing below tests a missing blob"
  fi
  if git -C "$treeless" cat-file -e "master^{tree}" 2>/dev/null; then
    fail "c58: fixture" "master's tree is readable offline, so nothing below tests a missing tree"
  fi
  expect_refused "c58: offline, a branch whose house.json blob was never fetched is not judged by a direct HEAD" \
    "no remote has" "$partial" branch -f master dev
  # A hook that let the move above through would leave master on dev.
  unguarded "$partial" branch -f master origin/master
  onto=$(git -C "$partial" rev-parse dev)
  printf 'update refs/heads/master %s\nupdate refs/heads/rel %s\n' "$onto" "$onto" >"$TMP_ROOT/c58.in"
  label="c58: offline, one unfetched house.json does not hide the readable one of a later line"
  run_git "$partial" update-ref --stdin <"$TMP_ROOT/c58.in"
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"refs/heads/rel ->"* ]]; then
    pass "$label"
  else
    fail "$label" "exit $RUN_CODE, and rel, which its own local house.json protects, was not refused: $RUN_OUT"
  fi
  expect_refused "c58: offline from its promisor, a push over a remote commit whose house.json was never fetched is not judged by a direct HEAD" \
    "house pre-push: refusing" "$partial" push --force "$TMP_ROOT/c58-other.git" dev:refs/heads/master
  onto=$(git -C "$bare" commit-tree -p HEAD -m unpublished "HEAD^{tree}")
  expect_refused "c58: offline, a HEAD whose own house.json was never fetched refuses rather than read as not adopted" \
    "cannot be read" "$bare" update-ref refs/heads/master "$onto"
  expect_refused "c58: offline and treeless, a branch whose tree was never fetched is not judged by a direct HEAD" \
    "no remote has" "$treeless" branch -f master dev
  unguarded "$treeless" branch -f master origin/master
  GIT_NO_LAZY_FETCH=1 expect_refused "c58: nor with git's lazy fetching off, where the tree reads as holding no house.json" \
    "no remote has" "$treeless" branch -f master dev
  unguarded "$treeless" branch -f master origin/master
  unguarded "$treeless" checkout -q bare-dev
  expect_refused "c58: offline and treeless, a HEAD with no house.json does not fail a branch open" \
    "no remote has" "$treeless" branch -f master bare-dev
  # pre-push asks for every remote commit's manifest in one git process, which
  # dies on the first one it cannot fetch: the later lines are still read.
  label="c58: offline, one unfetched house.json does not hide the readable one of a later push line"
  run_git "$partial" push --force "$TMP_ROOT/c58-other.git" dev:refs/heads/master dev:refs/heads/rel
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"refs/heads/rel ("* ]]; then
    pass "$label"
  else
    fail "$label" "expected rel to be named in a refusal: $RUN_OUT"
  fi

  # A transaction the hook never read is one it never refused, so an `awk`
  # that fails must refuse the move, not allow it (#904). Here awk exits 1 and
  # master, which a working hook protects, is moved onto unpublished work.
  r="$TMP_ROOT/c59"; new_adopted_repo "$r" pr
  git -C "$r" branch -q feat/y master
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/x.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  mkdir -p "$TMP_ROOT/c59-bin"
  printf '#!/bin/sh\nexit 1\n' >"$TMP_ROOT/c59-bin/awk"
  chmod +x "$TMP_ROOT/c59-bin/awk"
  expect_ok "c59: with a working awk, the unprotected move is allowed" \
    "$r" branch -f feat/y feat/x
  PATH="$TMP_ROOT/c59-bin:$PATH" expect_refused "c59: with an awk that fails, the hook refuses rather than allow a move it did not read" \
    "refusing rather than guessing" "$r" branch -f master feat/x
  # Where this guard has no say, the failing awk refuses nothing either.
  new_adopted_repo "$TMP_ROOT/c59n" none
  PATH="$TMP_ROOT/c59-bin:$PATH" expect_ok "c59: with an awk that fails, a repo with no house.json is not refused" \
    "$TMP_ROOT/c59n" branch new-branch
  init_repo "$TMP_ROOT/c59-unborn"
  install_floor "$TMP_ROOT/c59-unborn"
  arm "$TMP_ROOT/c59-unborn"
  PATH="$TMP_ROOT/c59-bin:$PATH" expect_ok "c59: with an awk that fails, a repo with no commit and no house.json is not refused" \
    "$TMP_ROOT/c59-unborn" commit -q --allow-empty -m first
  # A relative GIT_DIR names nothing from a work tree elsewhere, so the
  # manifest reads failed there and read as "no house.json" (#913, #916).
  git -C "$TMP_ROOT/c59n" checkout -q -b feat/x
  stage "$TMP_ROOT/c59n" "src/x.js" "unpublished"
  git -C "$TMP_ROOT/c59n" commit -q -m "unpublished"
  mkdir -p "$TMP_ROOT/c59-tree"
  # c59_move <repo name>: moves its master to feat/x through a relative GIT_DIR.
  c59_move() {
    RUN_OUT=$(cd "$TMP_ROOT" && GIT_DIR="$1/.git" GIT_WORK_TREE="$TMP_ROOT/c59-tree" git update-ref refs/heads/master refs/heads/feat/x 2>&1)
    RUN_CODE=$?
  }
  label="c59: with a working awk, a relative GIT_DIR and a work tree elsewhere, the move of master is refused"
  c59_move c59
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"no remote has"* ]]; then pass "$label"; else fail "$label" "exit $RUN_CODE: $RUN_OUT"; fi
  label="c59: and refused with a relative GIT_COMMON_DIR"
  GIT_COMMON_DIR=c59/.git c59_move c59
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"no remote has"* ]]; then pass "$label"; else fail "$label" "exit $RUN_CODE: $RUN_OUT"; fi
  label="c59: and refused with a relative GIT_OBJECT_DIRECTORY"
  GIT_OBJECT_DIRECTORY=c59/.git/objects c59_move c59
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"no remote has"* ]]; then pass "$label"; else fail "$label" "exit $RUN_CODE: $RUN_OUT"; fi
  label="c59: and refused with an awk that fails"
  PATH="$TMP_ROOT/c59-bin:$PATH" c59_move c59
  if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"refusing rather than guessing"* ]]; then pass "$label"; else fail "$label" "exit $RUN_CODE: $RUN_OUT"; fi
  label="c59: with an awk that fails, the same move in a repo with no house.json is not refused"
  PATH="$TMP_ROOT/c59-bin:$PATH" c59_move c59n
  if [[ "$RUN_CODE" -eq 0 ]]; then pass "$label"; else fail "$label" "exit $RUN_CODE: $RUN_OUT"; fi

  # Cost. pack-refs and gc hand this hook every branch at once with no old
  # value stated, a transaction can move many branches, and a fetch into a
  # branch carries every remote-tracking ref it updates. The hook must stay
  # linear in the number of lines: a lookup that scanned the whole ref list per
  # line made 500 branches take over a minute in bash 3.2.
  #
  # Each shape is measured at a size and at 8 times it, and the cost of a
  # one-line transaction (the start-up cost) is taken off both, so a small
  # quadratic term has nothing to hide behind: linear work gives 8, quadratic
  # work 64, and a quadratic term that is a tenth of the linear cost at the
  # smaller size already gives 13. The limit is 12. It is a RATIO of CPU time,
  # not a number of seconds, so it holds on a slow runner and beside the other
  # parts of this file, and each cost is the least of up to 5 samples, since
  # load and slower cores only ever add; sampling stops once the ratio is
  # inside the limit, and the count is printed. The smaller cost is floored at
  # 10 ms so timer granularity cannot turn noise into a large ratio.
  r="$TMP_ROOT/c48"; new_adopted_repo "$r" pr
  seed=$(git -C "$r" rev-parse master)
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/x.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  moved_to=$(git -C "$r" rev-parse HEAD)
  # Two more tips whose house.json differ from HEAD's and from each other, so
  # the mixed shape alternates between two manifests no line shares with HEAD:
  # each distinct manifest must be parsed once, not once per line.
  for side in 1 2; do
    git -C "$r" checkout -q -b "c48-side$side" master
    printf '{"branchPolicy": "pr", "protectedBranches": ["master", "main", "side%s"], "carveOuts": []}\n' "$side" >"$r/house.json"
    git -C "$r" add house.json
    git -C "$r" commit -q -m "side $side"
  done
  side1=$(git -C "$r" rev-parse c48-side1)
  side2=$(git -C "$r" rev-parse c48-side2)
  git -C "$r" checkout -q feat/x
  awk -v seed="$seed" -v s1="$side1" -v s2="$side2" -v to="$moved_to" -v out="$TMP_ROOT/c48" 'BEGIN {
    zero = "0000000000000000000000000000000000000000"
    print seed, to, "refs/heads/b1" >(out ".fetch")
    for (n = 1; n <= 3200; n++) {
      print "create refs/heads/b" n, seed >(out ".mk")
      print zero, seed, "refs/heads/b" n >(out ".pack")
      print seed, to, "refs/remotes/origin/b" n >(out ".fetch")
      if (n > 1600) continue
      tip = n % 2 ? s1 : s2
      print "create refs/heads/a" n, tip >(out ".mk")
      print seed, to, "refs/heads/b" n >(out ".move")
      print tip, to, "refs/heads/a" n >(out ".mixed")
    }
  }'
  unguarded "$r" update-ref --stdin <"$TMP_ROOT/c48.mk"
  unguarded "$r" pack-refs --all
  t_same=0
  for shape in pack move mixed fetch; do
    label="c48: a $shape-shaped transaction costs in proportion to its lines, start-up cost aside"
    large=1600 # the cheap shapes need more lines to cost anything measurable
    [[ "$shape" == pack || "$shape" == fetch ]] && large=3200
    for n in 1 $((large / 8)) $large; do head -n "$n" "$TMP_ROOT/c48.$shape" >"$TMP_ROOT/c48.in$n"; done
    t1=""; t_small=""; t_large=""; refused_at=""
    for ((sample = 1; sample <= 5; sample++)); do
      rt_cpu_least "$r" "$TMP_ROOT/c48.in1" t1 || refused_at=1
      rt_cpu_least "$r" "$TMP_ROOT/c48.in$((large / 8))" t_small || refused_at=$((large / 8))
      rt_cpu_least "$r" "$TMP_ROOT/c48.in$large" t_large || refused_at=$large
      [[ -n "$refused_at" ]] && break
      small=$((t_small - t1))
      [[ "$small" -lt 10 ]] && small=10
      [[ $((t_large - t1)) -le $((12 * small)) ]] && break
    done
    costs="1 line ${t1} ms CPU, $((large / 8)) lines ${t_small} ms, $large lines ${t_large} ms"
    if [[ -n "$refused_at" ]]; then
      fail "$label" "the hook refused unprotected branches at $refused_at lines"
    elif [[ "$sample" -gt 5 ]]; then
      fail "$label" "$costs: 8 times the lines cost more than 12 times as much, in 5 samples"
    else
      pass "$label ($costs, samples: $sample)"
    fi
    [[ "$shape" == move ]] && t_same=$t_small
    [[ "$shape" == mixed ]] && t_alt=$t_small
  done
  # A ratio again, of the same 200-line move with two alternating manifests to
  # one shared manifest: two parses more, not one per line. The shared cost is
  # floored at 10 ms of CPU for the reason above.
  label="c48: 200 branches alternating between two manifests cost a small multiple of one shared manifest"
  [[ "$t_same" -lt 10 ]] && t_same=10
  if [[ "$t_alt" -gt $((3 * t_same)) ]]; then
    fail "$label" "a shared manifest took ${t_same} ms CPU and alternating ones took ${t_alt} ms, more than 3x"
  else
    pass "$label (${t_same} ms and ${t_alt} ms CPU)"
  fi
else
  for label in \
    "c46: from a readable HEAD, an unprotected branch with an unreadable house.json moves" \
    "c46: from an unreadable HEAD, every branch move is still refused" \
    "c49: a branch only HEAD's house.json protects cannot move onto a commit no remote has" \
    "c49: a direct HEAD does not loosen a branch whose own commit says pr and lists it" \
    "c50: a direct HEAD cannot move a protected branch whose own house.json is unreadable" \
    "c50: a branch only HEAD protects, with an unreadable house.json of its own, cannot move" \
    "c55: a two-branch transaction (fwd order) refuses rel by its own manifest and not x1 by its own" \
    "c55: a two-branch transaction (rev order) refuses rel by its own manifest and not x1 by its own" \
    "c56: with a working sort, the unprotected move is allowed" \
    "c56: with a sort that fails, the hook refuses rather than leave the move undecided" \
    "c57: refusals print in the transaction's order (p1 p2)" \
    "c57: refusals print in the transaction's order (p2 p1)" \
    "c58: offline, a branch whose house.json blob was never fetched is not judged by a direct HEAD" \
    "c58: offline, one unfetched house.json does not hide the readable one of a later line" \
    "c58: offline from its promisor, a push over a remote commit whose house.json was never fetched is not judged by a direct HEAD" \
    "c58: offline, a HEAD whose own house.json was never fetched refuses rather than read as not adopted" \
    "c58: offline and treeless, a branch whose tree was never fetched is not judged by a direct HEAD" \
    "c58: nor with git's lazy fetching off, where the tree reads as holding no house.json" \
    "c58: offline and treeless, a HEAD with no house.json does not fail a branch open" \
    "c58: offline, one unfetched house.json does not hide the readable one of a later push line" \
    "c59: with a working awk, the unprotected move is allowed" \
    "c59: with an awk that fails, the hook refuses rather than allow a move it did not read" \
    "c59: with an awk that fails, a repo with no house.json is not refused" \
    "c59: with an awk that fails, a repo with no commit and no house.json is not refused" \
    "c59: with a working awk, a relative GIT_DIR and a work tree elsewhere, the move of master is refused" \
    "c59: and refused with a relative GIT_COMMON_DIR" \
    "c59: and refused with a relative GIT_OBJECT_DIRECTORY" \
    "c59: and refused with an awk that fails" \
    "c59: with an awk that fails, the same move in a repo with no house.json is not refused" \
    "c48: a pack-shaped transaction costs in proportion to its lines, start-up cost aside" \
    "c48: a move-shaped transaction costs in proportion to its lines, start-up cost aside" \
    "c48: a mixed-shaped transaction costs in proportion to its lines, start-up cost aside" \
    "c48: a fetch-shaped transaction costs in proportion to its lines, start-up cost aside" \
    "c48: 200 branches alternating between two manifests cost a small multiple of one shared manifest"
  do
    skip "$label" "$RT_WHY"
  done
fi

# --- 8c. pre-push: the strict default keeps HEAD's protected names (ADR 0027) --
echo "-- pre-push: strict default and protected names --"

# A repo protecting `release` as well. When the remote's release commit is not
# in this clone and no remote-tracking ref stands in (a push to a URL, or to a
# remote never fetched), the strict default applies, and it must still protect
# every name HEAD's house.json protects, as reading HEAD outright did.
r="$TMP_ROOT/c44"; new_adopted_repo "$r" pr
printf '{"branchPolicy": "pr", "protectedBranches": ["main", "release"], "carveOuts": []}\n' >"$r/house.json"
unguarded "$r" add house.json
unguarded "$r" commit -m "protect release too"
unguarded "$r" push -q origin master
clone_of "$r" "$TMP_ROOT/c44-clone"
git -C "$TMP_ROOT/c44-clone" checkout -q -b release
echo "release work" >"$TMP_ROOT/c44-clone/src/release.js"
git -C "$TMP_ROOT/c44-clone" add -A
git -C "$TMP_ROOT/c44-clone" commit -q -m "release work"
git -C "$TMP_ROOT/c44-clone" push -q origin release
release_sha=$(git -C "$TMP_ROOT/c44-clone" rev-parse release)
# Each case starts from the remote's release on that unfetched commit and no
# remote-tracking ref for it, so a push a broken hook let through (which moves
# both) cannot make the next case pass.
reset_release() {
  git -C "$r.git" update-ref refs/heads/release "$release_sha"
  unguarded "$r" update-ref -d refs/remotes/other/release
}
git -C "$r" checkout -q -b feat/x
stage "$r" "src/f.js" "feature work"
git -C "$r" commit -q -m "feature work"
reset_release
expect_refused "c44: a force push to a URL over a release commit this clone lacks is refused" \
  "is not in this clone" "$r" push --force "$r.git" feat/x:refs/heads/release
reset_release
expect_refused "c44: deleting release through a URL is refused" \
  "deleting a protected branch" "$r" push "$r.git" --delete release
git -C "$r" remote add other "$r.git"
reset_release
expect_refused "c45: a force push to a remote never fetched over a release commit this clone lacks is refused" \
  "is not in this clone" "$r" push --force other feat/x:refs/heads/release
reset_release
expect_refused "c45: deleting release through a remote never fetched is refused" \
  "deleting a protected branch" "$r" push other --delete release

# The same names hold where a remote-tracking ref stands in. origin/rel was
# last seen at a commit whose house.json protects only master and main; the
# remote has since moved rel to a commit this clone lacks; HEAD protects rel.
# The tracking ref decides the policy, and HEAD's names are still added.
r="$TMP_ROOT/c51"; new_adopted_repo "$r" pr
unguarded "$r" push -q origin master:refs/heads/rel
unguarded "$r" fetch -q origin
seen_sha=$(git -C "$r" rev-parse refs/remotes/origin/rel)
clone_of "$r" "$TMP_ROOT/c51-clone"
git -C "$TMP_ROOT/c51-clone" checkout -q -b rel origin/rel
echo "rel work" >"$TMP_ROOT/c51-clone/src/rel.js"
git -C "$TMP_ROOT/c51-clone" add -A
git -C "$TMP_ROOT/c51-clone" commit -q -m "rel work"
git -C "$TMP_ROOT/c51-clone" push -q origin rel
unseen_sha=$(git -C "$TMP_ROOT/c51-clone" rev-parse rel)
git -C "$r" checkout -q -b feat/x
printf '{"branchPolicy": "pr", "protectedBranches": ["main", "rel"], "carveOuts": []}\n' >"$r/house.json"
git -C "$r" add house.json
git -C "$r" commit -q -m "protect rel"
# Each case starts from the remote's rel on the unfetched commit and origin/rel
# where it was last seen, since a push a broken hook let through moves both.
reset_rel() {
  git -C "$r.git" update-ref refs/heads/rel "$unseen_sha"
  unguarded "$r" update-ref refs/remotes/origin/rel "$seen_sha"
}
reset_rel
expect_refused "c51: a force push over a commit this clone lacks keeps HEAD's protected names when a tracking ref stands in" \
  "is not in this clone" "$r" push --force origin feat/x:refs/heads/rel
reset_rel
expect_refused "c51: deleting a branch HEAD protects is refused when a tracking ref stands in" \
  "deleting a protected branch" "$r" push origin --delete rel

# A remote-tracking ref whose commit has no house.json says nothing about
# what the remote runs now, so it gets the strict default, never HEAD's
# reading: origin/main was last seen at a commit with no house.json, the
# remote has since moved main to a commit this clone lacks, and HEAD commits
# `direct`.
r="$TMP_ROOT/c52"; new_adopted_repo "$r" pr
unguarded "$r" checkout -q -b bare-main
unguarded "$r" rm -q house.json
unguarded "$r" commit -m "no house.json"
unguarded "$r" push -q origin bare-main:refs/heads/main
unguarded "$r" fetch -q origin
clone_of "$r" "$TMP_ROOT/c52-clone"
git -C "$TMP_ROOT/c52-clone" checkout -q -b main origin/main
echo "main work" >"$TMP_ROOT/c52-clone/src/main.js"
git -C "$TMP_ROOT/c52-clone" add -A
git -C "$TMP_ROOT/c52-clone" commit -q -m "main work"
git -C "$TMP_ROOT/c52-clone" push -q origin main
unguarded "$r" checkout -q -f -b feat/d master
write_manifest "$r" direct
git -C "$r" add house.json
git -C "$r" commit -q -m "direct on a feature branch"
expect_refused "c52: a tracking ref with no house.json gets the strict default, not a direct HEAD" \
  "is not in this clone" "$r" push --force origin feat/d:refs/heads/main

# The stand-in is read by its exact full name, and only for a configured
# remote. A local branch literally named refs/remotes/origin/main is not
# origin's tracking ref, so with none for main the strict default decides;
# and a push to a URL, colon and all, has no stand-in at all. HEAD commits
# `direct` and protects only master, so neither of its readings protects main.
r="$TMP_ROOT/c53"; new_adopted_repo "$r" pr
clone_of "$r" "$TMP_ROOT/c53-clone"
git -C "$TMP_ROOT/c53-clone" checkout -q -b main origin/master
echo "main work" >"$TMP_ROOT/c53-clone/src/main.js"
git -C "$TMP_ROOT/c53-clone" add -A
git -C "$TMP_ROOT/c53-clone" commit -q -m "main work"
git -C "$TMP_ROOT/c53-clone" push -q origin main
main_sha=$(git -C "$TMP_ROOT/c53-clone" rev-parse main)
unguarded "$r" checkout -q -b feat/d master
printf '{"branchPolicy": "direct", "protectedBranches": ["master"], "carveOuts": []}\n' >"$r/house.json"
unguarded "$r" add house.json
unguarded "$r" commit -m "direct, protecting only master"
unguarded "$r" branch "refs/remotes/origin/main" feat/d
expect_refused "c53: a local branch named like a tracking ref does not stand in for one" \
  "is not in this clone" "$r" push --force origin feat/d:refs/heads/main
# A push a broken hook let through above would have moved the remote's main.
git -C "$r.git" update-ref refs/heads/main "$main_sha"
expect_refused "c53: a push to a URL with a colon has no stand-in, so the strict default decides" \
  "is not in this clone" "$r" push --force "file://$r.git" feat/d:refs/heads/main

# Only a configured remote's tracking ref stands in. Here the push names `up`,
# a path to a repo and not a configured remote, while a leftover
# refs/remotes/up/main points at a commit that says `direct`. With no stand-in
# the strict default decides and main is refused; reading the leftover would
# allow it. HEAD commits `direct` and protects only master.
r="$TMP_ROOT/c54"; new_adopted_repo "$r" pr
git init -q --bare "$r/up"
clone_of "$r" "$TMP_ROOT/c54-clone"
git -C "$TMP_ROOT/c54-clone" checkout -q -b main origin/master
echo "main work" >"$TMP_ROOT/c54-clone/src/main.js"
git -C "$TMP_ROOT/c54-clone" add -A
git -C "$TMP_ROOT/c54-clone" commit -q -m "main work"
git -C "$TMP_ROOT/c54-clone" push -q "$r/up" main
unguarded "$r" checkout -q -b feat/d master
printf '{"branchPolicy": "direct", "protectedBranches": ["master"], "carveOuts": []}\n' >"$r/house.json"
unguarded "$r" add house.json
unguarded "$r" commit -m "direct, protecting only master"
unguarded "$r" update-ref refs/remotes/up/main feat/d
expect_refused "c54: a leftover tracking ref for a name that is not a configured remote does not stand in" \
  "is not in this clone" "$r" push --force up feat/d:refs/heads/main

# One push of many branches starts no more git processes than a push of one of
# each (#904): the pre-push guard is run directly, as git hands it the lines,
# with a `git` on PATH that counts its calls. Each update line's remote commit
# differs and carries the same house.json.
r="$TMP_ROOT/c61"; new_adopted_repo "$r" pr
git -C "$r" checkout -q -b feat/x
c61_zero=0000000000000000000000000000000000000000
c61_shas=()
for i in 1 2 3 4 5 6 7 8; do
  git -C "$r" commit -q --allow-empty -m "c61 $i"
  c61_shas[i]=$(git -C "$r" rev-parse HEAD)
done
c61_head=${c61_shas[8]}
mkdir -p "$TMP_ROOT/c61-bin"
printf '#!/bin/sh\necho x >>"%s"\nexec "%s" "$@"\n' "$TMP_ROOT/c61.log" "$(command -v git)" >"$TMP_ROOT/c61-bin/git"
chmod +x "$TMP_ROOT/c61-bin/git"
# c61_push <lines-file>: sets RUN_CODE, RUN_OUT and c61_calls.
c61_push() {
  : >"$TMP_ROOT/c61.log"
  RUN_OUT=$(cd "$r" && PATH="$TMP_ROOT/c61-bin:$PATH" bash .githooks/pre-push.d/10-house-branch origin "$r.git" <"$1" 2>&1)
  RUN_CODE=$?
  c61_calls=$(grep -c x "$TMP_ROOT/c61.log")
}
for kind in "creating" "updating"; do
  : >"$TMP_ROOT/c61.in"
  for i in 1 2 3 4 5 6 7 8; do
    old=$c61_zero
    [[ "$kind" == updating ]] && old=${c61_shas[i]}
    printf 'refs/heads/feat/x %s refs/heads/b%s %s\n' "$c61_head" "$i" "$old" >>"$TMP_ROOT/c61.in"
  done
  head -n 1 "$TMP_ROOT/c61.in" >"$TMP_ROOT/c61.one"
  c61_push "$TMP_ROOT/c61.one"
  one_code=$RUN_CODE one_calls=$c61_calls
  c61_push "$TMP_ROOT/c61.in"
  label="c61: $kind 8 branches starts as many git processes as $kind 1"
  if [[ "$one_code" -ne 0 || "$RUN_CODE" -ne 0 ]]; then
    fail "$label" "the hook refused: $RUN_OUT"
  elif [[ "$one_calls" -eq 0 || "$c61_calls" -ne "$one_calls" ]]; then
    fail "$label" "1 line took $one_calls git calls, 8 took $c61_calls"
  else
    pass "$label"
  fi
done

# One push, many answers: each line is still decided by its own remote commit,
# whatever lines sit around it. rel's says pr and protects rel; x1's says
# direct; held's is a commit this clone lacks; gone is deleted; new1 and a tag
# are created.
r="$TMP_ROOT/c62"; new_adopted_repo "$r" pr
for b in rel x1; do
  git -C "$r" checkout -q -b "$b" master
  policy="pr"
  [[ "$b" == x1 ]] && policy="direct"
  printf '{"branchPolicy": "%s", "protectedBranches": ["main", "rel", "x1"], "carveOuts": []}\n' "$policy" >"$r/house.json"
  unguarded "$r" add house.json
  unguarded "$r" commit -m "$b manifest"
done
unguarded "$r" push -q origin rel x1 master:held master:gone
unguarded "$r" fetch -q origin
clone_of "$r" "$TMP_ROOT/c62-clone"
git -C "$TMP_ROOT/c62-clone" checkout -q -b held origin/held
echo "held work" >"$TMP_ROOT/c62-clone/src/held.js"
git -C "$TMP_ROOT/c62-clone" add -A
git -C "$TMP_ROOT/c62-clone" commit -q -m "held work"
git -C "$TMP_ROOT/c62-clone" push -q origin held
git -C "$r" checkout -q -b feat/x master
printf '{"branchPolicy": "pr", "protectedBranches": ["main", "held", "gone"], "carveOuts": []}\n' >"$r/house.json"
git -C "$r" add house.json
git -C "$r" commit -q -m "protect held and gone"
unguarded "$r" tag v1
run_git "$r" push --force origin refs/tags/v1 :gone feat/x:refs/heads/new1 \
  feat/x:refs/heads/x1 feat/x:refs/heads/held feat/x:refs/heads/rel feat/x:refs/heads/master
label="c62: a push of many refs decides each branch by its own remote commit"
named=$(printf '%s\n' "$RUN_OUT" | sed -n 's,^  refs/heads/\([^ ]*\) (.*,\1,p' | sort | tr '\n' ' ')
if [[ "$RUN_CODE" -ne 0 && "$named" == "gone held master rel " ]]; then
  pass "$label"
else
  fail "$label" "the refusals named: $named -- $RUN_OUT"
fi

fi
if part_on 3; then
# --- 9. the policy is read from HEAD, not from the working tree --------------
echo "-- policy source --"

# One Write to house.json must not turn the floor off. The committed manifest
# is the policy; a working-tree edit only counts once it lands on the protected
# branch, which takes the PR this guard is asking for.
r="$TMP_ROOT/c24"; new_adopted_repo "$r" pr
write_manifest "$r" direct
stage "$r" "src/a.js" "policy rewritten in the working tree"
expect_refused "an uncommitted branchPolicy: direct does not weaken the floor" \
  "needs a PR" "$r" commit -m "sneaky"

# The mirror, so the rule reads as "HEAD is the source" and not as "take the
# stricter of the two": a committed `direct` policy is honoured.
r="$TMP_ROOT/c25"; new_adopted_repo "$r" direct
write_manifest "$r" pr
stage "$r" "src/a.js" "policy tightened in the working tree only"
expect_ok "an uncommitted branchPolicy: pr does not arm a direct-policy repo" \
  "$r" commit -m "direct policy stands"

# pre-push reads the policy from the commit the REMOTE has, so a push cannot
# carry the manifest that would have allowed it.
r="$TMP_ROOT/c26"; new_adopted_repo "$r" pr
write_manifest "$r" direct
unguarded "$r" add -A
unguarded "$r" commit -m "weaken the policy on master"
expect_refused "a pushed commit cannot carry its own weaker policy" \
  "needs a PR" "$r" push origin master

# A replace ref rewrites what every object READS as, `HEAD:house.json`
# included, without moving a single ref. The floor reads the manifest with
# --no-replace-objects, so `git replace` is not a way to hand the guards a
# policy that was never committed to the protected branch.
r="$TMP_ROOT/c31"; new_adopted_repo "$r" pr
git -C "$r" checkout -q -b side
write_manifest "$r" direct
git -C "$r" add house.json
git -C "$r" commit -q -m "a direct policy on a side branch"
git -C "$r" checkout -q -f master
git -C "$r" replace -f master side
stage "$r" "src/a.js" "policy swapped by a replace ref"
expect_refused "a replace ref does not change the policy the floor reads" \
  "house pre-commit" "$r" commit -m "replaced"

# A repo that adopts house before its first commit has no HEAD to read, so the
# working-tree manifest is the only source there is.
r="$TMP_ROOT/c27"; init_repo "$r"
write_manifest "$r" pr
install_floor "$r"
arm "$r"
stage "$r" "src/a.js" "first commit ever"
expect_refused "before the first commit the working-tree house.json is read" \
  "needs a PR" "$r" commit -m "initial"

# --- 9b. the policy comes from the ref it governs (ADR 0027) -----------------
echo "-- policy from the governed ref --"

# reference-transaction used to read the policy from HEAD, so a feature branch
# that committed `direct` stood the guard down for a move of master made from
# that branch. The protected branch's own commit is the policy that governs it.
if [[ "$RT_SUPPORTED" -eq 1 ]]; then
  r="$TMP_ROOT/c33"; new_adopted_repo "$r" pr
  git -C "$r" checkout -q -b feat/x
  write_manifest "$r" direct
  git -C "$r" add house.json
  git -C "$r" commit -q -m "a direct policy on a feature branch"
  stage "$r" "src/u.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  unpublished=$(git -C "$r" rev-parse HEAD)
  expect_refused "c33: a direct policy committed on HEAD does not let master move to an unpublished commit" \
    "no remote has" "$r" update-ref refs/heads/master "$unpublished"

  # The same from a HEAD with no house.json at all: "not adopted on this
  # branch" is not "not adopted on master".
  r="$TMP_ROOT/c34"; new_adopted_repo "$r" pr
  git -C "$r" checkout -q -b feat/x
  git -C "$r" rm -q house.json
  git -C "$r" commit -q -m "no manifest on this branch"
  stage "$r" "src/u.js" "unpublished"
  git -C "$r" commit -q -m "unpublished"
  unpublished=$(git -C "$r" rev-parse HEAD)
  expect_refused "c34: a HEAD with no house.json does not let master move to an unpublished commit" \
    "no remote has" "$r" update-ref refs/heads/master "$unpublished"

  # The legitimate route: `direct` lands on master through a PR, and from then
  # on master's own commit says so.
  r="$TMP_ROOT/c38"; new_adopted_repo "$r" pr
  land_policy "$r" "$TMP_ROOT/c38-clone" direct
  expect_ok "c38: a fast-forward pull brings a merged direct policy onto master" \
    "$r" pull -q --ff-only
  stage "$r" "src/a.js" "direct is on master now"
  expect_ok "c38: once direct is on master, a commit on master passes" \
    "$r" commit -m "direct on master"
else
  for label in \
    "c33: a direct policy committed on HEAD does not let master move to an unpublished commit" \
    "c34: a HEAD with no house.json does not let master move to an unpublished commit" \
    "c38: a fast-forward pull brings a merged direct policy onto master" \
    "c38: once direct is on master, a commit on master passes"
  do
    skip "$label" "$RT_WHY"
  done
fi

# pre-push used to fall back to HEAD when the remote's commit was not in this
# clone. That commit is what the remote runs, so its stand-in is this clone's
# last sight of it (refs/remotes/<remote>/<branch>), and with none, the strict
# default; never HEAD.
r="$TMP_ROOT/c35"; new_adopted_repo "$r" pr
git -C "$r" checkout -q -b feat/x
write_manifest "$r" direct
git -C "$r" add house.json
git -C "$r" commit -q -m "a direct policy on a feature branch"
advance_remote "$r" "$TMP_ROOT/c35-clone"
expect_refused "c35: a remote commit this clone lacks is judged by origin/master's policy, not HEAD's" \
  "is not in this clone" "$r" push --force origin feat/x:master

r="$TMP_ROOT/c36"; new_adopted_repo "$r" pr
git -C "$r" checkout -q -b feat/x
write_manifest "$r" direct
git -C "$r" add house.json
git -C "$r" commit -q -m "a direct policy on a feature branch"
advance_remote "$r" "$TMP_ROOT/c36-clone"
unguarded "$r" update-ref -d refs/remotes/origin/master
expect_refused "c36: with no remote-tracking ref either, the strict default refuses" \
  "is not in this clone" "$r" push --force origin feat/x:master

# The positive control: the remote's policy as this clone last saw it is
# `direct`, landed through a PR, so the same push over a commit this clone
# lacks is allowed.
r="$TMP_ROOT/c37"; new_adopted_repo "$r" pr
land_policy "$r" "$TMP_ROOT/c37-clone" direct
git -C "$r" fetch -q origin
git -C "$r" checkout -q -b feat/x origin/master
stage "$r" "src/f.js" "feature work"
git -C "$r" commit -q -m "feature work"
advance_remote "$r" "$TMP_ROOT/c37-clone2" "src/again.js"
expect_ok "c37: origin/master's merged direct policy governs a push over a commit this clone lacks" \
  "$r" push -q --force origin feat/x:master

# --- 9c. the ordinary clones stay green ---------------------------------------
echo "-- fresh, shallow and offline clones --"

r="$TMP_ROOT/c39"; new_adopted_repo "$r" pr
fresh="$TMP_ROOT/c39-fresh"
clone_of "$r" "$fresh"
bash "$ARM" --repo "$fresh" >/dev/null 2>&1
if same_dir "$(git -C "$fresh" config --get core.hooksPath)" "$fresh/.githooks"; then
  pass "c39: a fresh clone of a pr repo is armed by the arming script"
else
  fail "c39: a fresh clone of a pr repo is armed by the arming script" \
    "core.hooksPath is [$(git -C "$fresh" config --get core.hooksPath)]"
fi
stage "$fresh" "src/a.js" "on master"
expect_refused "c39: a fresh clone refuses a commit on master" "needs a PR" \
  "$fresh" commit -m "on master"
git -C "$fresh" checkout -q -b feat/x
expect_ok "c39: a fresh clone commits on a feature branch" "$fresh" commit -m "feature"
expect_ok "c39: a fresh clone pushes a feature branch" "$fresh" push -q origin feat/x

r="$TMP_ROOT/c40"; new_adopted_repo "$r" pr
advance_remote "$r" "$TMP_ROOT/c40-clone"
shallow="$TMP_ROOT/c40-shallow"
clone_of "$r" "$shallow" --depth 1 --no-local
arm "$shallow"
stage "$shallow" "src/a.js" "on master"
expect_refused "c40: a shallow clone refuses a commit on master" "needs a PR" \
  "$shallow" commit -m "on master"
git -C "$shallow" checkout -q -b feat/x
expect_ok "c40: a shallow clone commits on a feature branch" "$shallow" commit -m "feature"
expect_ok "c40: a shallow clone pushes a feature branch" "$shallow" push -q origin feat/x
git -C "$shallow" checkout -q master
advance_remote "$r" "$TMP_ROOT/c40-clone2" "src/again.js"
run_git "$shallow" pull -q --ff-only
if [[ "$RUN_CODE" -ne 0 ]]; then
  fail "c40: a shallow clone fast-forwards master from the remote" "exit $RUN_CODE: $RUN_OUT"
elif [[ ! -f "$shallow/src/again.js" ]]; then
  fail "c40: a shallow clone fast-forwards master from the remote" "the pull moved nothing"
else
  pass "c40: a shallow clone fast-forwards master from the remote"
fi

# No hook fetches: with the remote unreachable every answer comes from the
# refs this clone already has.
r="$TMP_ROOT/c41"; new_adopted_repo "$r" pr
git -C "$r" remote set-url origin "$TMP_ROOT/c41-gone.git"
git -C "$r" checkout -q -b feat/x
stage "$r" "src/f.js" "feature work"
expect_ok "c41: offline, a commit on a feature branch passes" "$r" commit -m "feature"
git -C "$r" checkout -q master
echo "local only" >"$r/src/local.js"
unguarded "$r" add -A
unguarded "$r" commit -m "unpushed work on master"
expect_ok "c41: offline, master resets to origin/master" "$r" reset -q --hard origin/master
stage "$r" "src/a.js" "on master"
expect_refused "c41: offline, a commit on master is still refused" "needs a PR" \
  "$r" commit -m "on master"

# --- 9d. the floor is armed under any policy (ADR 0027) -----------------------
echo "-- arming under branchPolicy direct --"

# The floor's dispatchers also run the secrets scaffolds render writes beside
# the branch guard. The arming script armed only a pr repo, so under direct the
# secrets backstop never ran. Now it arms, the secrets hook refuses, and the
# branch guard still stands down.
r="$TMP_ROOT/c42"; new_adopted_repo "$r" direct
disarm "$r"
cp "$SECRETS_SCAFFOLD" "$r/.githooks/pre-commit.d/20-secrets"
chmod +x "$r/.githooks/pre-commit.d/20-secrets"
git -C "$r" add .githooks/pre-commit.d/20-secrets
git -C "$r" commit -q -m "the secrets scaffold"
bash "$ARM" --repo "$r" >/dev/null 2>&1
if same_dir "$(git -C "$r" config --get core.hooksPath)" "$r/.githooks"; then
  pass "c42: branchPolicy direct: the arming script arms the floor"
else
  fail "c42: branchPolicy direct: the arming script arms the floor" \
    "core.hooksPath is [$(git -C "$r" config --get core.hooksPath)]"
fi
stage "$r" ".env" "TOKEN=not-a-real-one"
expect_refused "c42: branchPolicy direct: 20-secrets refuses a staged .env" \
  "secrets or sensitive data" "$r" commit -m "a secret"
git -C "$r" rm -q --cached .env
rm -f "$r/.env"
stage "$r" "src/a.js" "direct policy"
expect_ok "c42: branchPolicy direct: a commit on master still passes" "$r" commit -m "direct"

# Applicability comes from the committed house.json, as the hooks read it: an
# uncommitted edit to direct in a fresh clone no longer leaves it unarmed while
# the committed pr policy still governs every commit.
r="$TMP_ROOT/c43"; new_adopted_repo "$r" pr
fresh="$TMP_ROOT/c43-fresh"
clone_of "$r" "$fresh"
write_manifest "$fresh" direct
bash "$ARM" --repo "$fresh" >/dev/null 2>&1
if same_dir "$(git -C "$fresh" config --get core.hooksPath)" "$fresh/.githooks"; then
  pass "c43: an uncommitted direct in a fresh clone does not stop arming"
else
  fail "c43: an uncommitted direct in a fresh clone does not stop arming" \
    "core.hooksPath is [$(git -C "$fresh" config --get core.hooksPath)]"
fi
stage "$fresh" "src/a.js" "on master"
expect_refused "c43: the committed pr policy still refuses a commit on master" "needs a PR" \
  "$fresh" commit -m "on master"

# A session started above several clones arms each house repo under it. Which
# child counts is read the same HEAD-first way: a manifest that is committed
# but deleted from the working tree still makes the child a house repo.
parent="$TMP_ROOT/c47-parent"
mkdir -p "$parent"
r="$parent/child"; new_adopted_repo "$r" pr
disarm "$r"
rm -f "$r/house.json"
if command -v jq >/dev/null 2>&1; then
  printf '{"cwd": "%s"}\n' "$parent" | bash "$ARM" >/dev/null 2>&1
  if same_dir "$(git -C "$r" config --get core.hooksPath)" "$r/.githooks"; then
    pass "c47: a child repo whose house.json is committed but deleted from the working tree is armed"
  else
    fail "c47: a child repo whose house.json is committed but deleted from the working tree is armed" \
      "core.hooksPath is [$(git -C "$r" config --get core.hooksPath)]"
  fi
else
  skip "c47: a child repo whose house.json is committed but deleted from the working tree is armed" \
    "jq is not on PATH, and the session-start path needs it to read the payload"
fi

# An offline partial clone whose HEAD house.json was never fetched: the hooks
# refuse there rather than read the working tree, so arming must neither read
# the working tree in its place nor read the repo as not adopted (#904).
r="$TMP_ROOT/c60"; new_adopted_repo "$r" pr
git -C "$r.git" config uploadpack.allowFilter true
parent="$TMP_ROOT/c60-parent"
mkdir -p "$parent"
# A HEAD that has no house.json stays unarmed, partial clone or not.
new_adopted_repo "$TMP_ROOT/c60n" none
git -C "$TMP_ROOT/c60n.git" config uploadpack.allowFilter true
git clone -q --no-checkout --filter=blob:none "file://$TMP_ROOT/c60n.git" "$TMP_ROOT/c60-none" 2>/dev/null
git clone -q --no-checkout --filter=blob:none "file://$r.git" "$parent/blobless" 2>/dev/null
git clone -q --no-checkout --filter=blob:none "file://$r.git" "$TMP_ROOT/c60-off" 2>/dev/null
git clone -q --no-checkout --filter=tree:0 "file://$r.git" "$TMP_ROOT/c60-treeless" 2>/dev/null
git clone -q --no-checkout --filter=tree:0 "file://$TMP_ROOT/c60n.git" "$TMP_ROOT/c60-none-treeless" 2>/dev/null
for c in "$parent/blobless" "$TMP_ROOT/c60-off" "$TMP_ROOT/c60-treeless" "$TMP_ROOT/c60-none"; do
  install_floor "$c"
done
# The working tree turns the github module off; it is not the policy.
printf '{"modules": {"github": {"enabled": false}}}\n' >"$TMP_ROOT/c60-off/house.json"
mv "$r.git" "$TMP_ROOT/c60-gone.git"
mv "$TMP_ROOT/c60n.git" "$TMP_ROOT/c60n-gone.git"
for c in "$parent/blobless" "$TMP_ROOT/c60-off" "$TMP_ROOT/c60-treeless"; do
  if git -C "$c" cat-file -e HEAD:house.json 2>/dev/null; then
    fail "c60: fixture" "HEAD:house.json is readable offline in $c, so nothing below tests an unread policy"
  fi
done
for c in "off:a working tree that turns the github module off" "treeless:a treeless clone"; do
  label="c60: an unread HEAD house.json still arms, with ${c#*:}"
  bash "$ARM" --repo "$TMP_ROOT/c60-${c%%:*}" >/dev/null 2>&1
  if same_dir "$(git -C "$TMP_ROOT/c60-${c%%:*}" config --get core.hooksPath)" "$TMP_ROOT/c60-${c%%:*}/.githooks"; then
    pass "$label"
  else
    fail "$label" "core.hooksPath is [$(git -C "$TMP_ROOT/c60-${c%%:*}" config --get core.hooksPath)]"
  fi
done
git -C "$TMP_ROOT/c60-treeless" config --unset core.hooksPath
GIT_NO_LAZY_FETCH=1 bash "$ARM" --repo "$TMP_ROOT/c60-treeless" >/dev/null 2>&1
if [[ -n "$(git -C "$TMP_ROOT/c60-treeless" config --get core.hooksPath)" ]]; then
  pass "c60: and a treeless clone with git's lazy fetching off (#916)"
else
  fail "c60: and a treeless clone with git's lazy fetching off (#916)" "core.hooksPath is unset"
fi
bash "$ARM" --repo "$TMP_ROOT/c60-none" >/dev/null 2>&1
if [[ -z "$(git -C "$TMP_ROOT/c60-none" config --get core.hooksPath)" ]]; then
  pass "c60: a partial clone whose HEAD has no house.json is not armed"
else
  fail "c60: a partial clone whose HEAD has no house.json is not armed" \
    "core.hooksPath is [$(git -C "$TMP_ROOT/c60-none" config --get core.hooksPath)]"
fi
# An unread HEAD does not show that the repo adopted house, so with no floor
# checked out there is nothing to say about one.
RUN_OUT=$(bash "$ARM" --repo "$TMP_ROOT/c60-none-treeless" 2>&1)
if [[ -z "$RUN_OUT" ]]; then
  pass "c60: an unread HEAD with no floor checked out is silent"
else
  fail "c60: an unread HEAD with no floor checked out is silent" "it printed: $RUN_OUT"
fi
if command -v jq >/dev/null 2>&1; then
  printf '{"cwd": "%s"}\n' "$parent" | bash "$ARM" >/dev/null 2>&1
  if same_dir "$(git -C "$parent/blobless" config --get core.hooksPath)" "$parent/blobless/.githooks"; then
    pass "c60: a child repo with an unread HEAD house.json is armed"
  else
    fail "c60: a child repo with an unread HEAD house.json is armed" \
      "core.hooksPath is [$(git -C "$parent/blobless" config --get core.hooksPath)]"
  fi
else
  skip "c60: a child repo with an unread HEAD house.json is armed" \
    "jq is not on PATH, and the session-start path needs it to read the payload"
fi

# A treeless clone that never checked HEAD out holds, offline, no tree that
# could name house.json: whether there is one is unread, not no (#904). The
# pre-commit dispatcher is run directly, since `git commit` needs the tree too.
r="$TMP_ROOT/c63"; new_adopted_repo "$r" pr
new_adopted_repo "$TMP_ROOT/c63n" none
git -C "$r.git" config uploadpack.allowFilter true
git -C "$TMP_ROOT/c63n.git" config uploadpack.allowFilter true
git clone -q --no-checkout --filter=tree:0 "file://$r.git" "$TMP_ROOT/c63-treeless" 2>/dev/null
git clone -q --no-checkout --filter=blob:none "file://$TMP_ROOT/c63n.git" "$TMP_ROOT/c63-none-blobless" 2>/dev/null
git clone -q --filter=tree:0 "file://$TMP_ROOT/c63n.git" "$TMP_ROOT/c63-none-treeless" 2>/dev/null
init_repo "$TMP_ROOT/c63-unborn"
init_repo "$TMP_ROOT/c63-unborn-direct"
write_manifest "$TMP_ROOT/c63-unborn-direct" direct
for c in treeless none-blobless none-treeless unborn unborn-direct; do
  install_floor "$TMP_ROOT/c63-$c"
done
mv "$r.git" "$TMP_ROOT/c63-gone.git"
mv "$TMP_ROOT/c63n.git" "$TMP_ROOT/c63n-gone.git"
if git -C "$TMP_ROOT/c63-treeless" cat-file -e 'HEAD^{tree}' 2>/dev/null; then
  fail "c63: fixture" "HEAD's tree is readable offline, so nothing below tests an unread tree"
fi
# c63_pre_commit <name>: runs that fixture's pre-commit hook.
c63_pre_commit() {
  RUN_OUT=$(cd "$TMP_ROOT/c63-$1" && bash .githooks/pre-commit 2>&1)
  RUN_CODE=$?
}
c63_pre_commit treeless
label="c63: offline, a HEAD whose tree was never fetched refuses the commit rather than read as not adopted"
if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"cannot be read"* ]]; then
  pass "$label"
else
  fail "$label" "exit $RUN_CODE: $RUN_OUT"
fi
for c in "none-blobless:a blobless clone with no house.json" "none-treeless:a treeless clone with no house.json" \
  "unborn:a repo with no commit and no house.json" "unborn-direct:a repo with no commit and a direct house.json"; do
  c63_pre_commit "${c%%:*}"
  label="c63: ${c#*:} is not refused"
  if [[ "$RUN_CODE" -eq 0 ]]; then
    pass "$label"
  else
    fail "$label" "exit $RUN_CODE: $RUN_OUT"
  fi
done
# With GIT_NO_LAZY_FETCH set, git answers for an unfetched tree as it does for
# a tree with no such path (#913).
GIT_NO_LAZY_FETCH=1 c63_pre_commit treeless
label="c63: with lazy fetching off, a HEAD whose tree was never fetched refuses the commit too"
if [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"cannot be read"* ]]; then
  pass "$label"
else
  fail "$label" "exit $RUN_CODE: $RUN_OUT"
fi

# Without the list of branches every line reads as a creation, which is
# allowed, so a `for-each-ref` that fails must refuse (#904). git puts its own
# folder first on a hook's PATH, so the dispatcher is run directly, as git hands
# it the lines, with a `git` that fails for that one command.
r="$TMP_ROOT/c64"; new_adopted_repo "$r" pr
git -C "$r" checkout -q -b feat/x
stage "$r" "src/x.js" "unpublished"
git -C "$r" commit -q -m "unpublished"
c64_move="0000000000000000000000000000000000000000 $(git -C "$r" rev-parse HEAD) refs/heads/master"
new_adopted_repo "$TMP_ROOT/c64n" none
init_repo "$TMP_ROOT/c64-unborn"
write_manifest "$TMP_ROOT/c64-unborn" pr
install_floor "$TMP_ROOT/c64-unborn"
mkdir -p "$TMP_ROOT/c64-bin"
printf '#!/bin/sh\nfor a in "$@"; do [ "$a" = for-each-ref ] && exit 128; done\nexec "%s" "$@"\n' \
  "$(command -v git)" >"$TMP_ROOT/c64-bin/git"
chmod +x "$TMP_ROOT/c64-bin/git"
# c64_txn <dir>: hands <dir>'s hook the move of master.
c64_txn() {
  RUN_OUT=$(cd "$1" && printf '%s\n' "$c64_move" | PATH="$TMP_ROOT/c64-bin:$PATH" bash .githooks/reference-transaction prepared 2>&1)
  RUN_CODE=$?
}
# c64_expect <label> <dir> refused|allowed
c64_expect() {
  c64_txn "$2"
  if [[ "$3" == refused && "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"refusing rather than guessing"* ]] \
    || [[ "$3" == allowed && "$RUN_CODE" -eq 0 ]]; then
    pass "$1"
  else
    fail "$1" "expected $3, got exit $RUN_CODE: $RUN_OUT"
  fi
}
c64_expect "c64: with a for-each-ref that fails, a move of master is refused" "$r" refused
unguarded "$r" checkout -q -b bare
unguarded "$r" rm -q house.json
unguarded "$r" commit -m "no house.json"
c64_expect "c64: and refused from a HEAD with no house.json, since master has one" "$r" refused
c64_expect "c64: a repo with no house.json is not refused" "$TMP_ROOT/c64n" allowed
c64_expect "c64: a repo with no commit yet is not refused" "$TMP_ROOT/c64-unborn" allowed
expect_ok "c64: in a healthy repo, creating a branch is not refused" "$r" branch new-branch feat/x

# --- 10. escapes and machine state -------------------------------------------
echo "-- escapes --"

# A commit that never saw the hooks at all (any git, any means) is still stopped
# at the push. This is the modern-git counterpart of the --no-verify case above,
# which git 2.28+ refuses at the ref transaction instead.
r="$TMP_ROOT/c28"; new_adopted_repo "$r"
mkdir -p "$TMP_ROOT/c28-nohooks"
stage "$r" "src/skip.js" "landed by other means"
run_git "$r" -c core.hooksPath="$TMP_ROOT/c28-nohooks" commit -m "no hooks ran"
if [[ "$RUN_CODE" -ne 0 ]]; then
  fail "a commit made with the hooks switched off is refused at push" \
    "the seeding commit itself failed: $RUN_OUT"
else
  expect_refused "a commit made with the hooks switched off is refused at push" \
    "needs a PR" "$r" push origin master
fi

# core.hooksPath is machine state, and a config include can set it: this pins
# that `git config --get` (what house doctor and the PreToolUse hook read)
# reports the included value, so a disarmed clone reads as disarmed.
r="$TMP_ROOT/c29"; new_adopted_repo "$r"
printf '[core]\n\thooksPath = /dev/null\n' >"$r/.git/extra-config"
git -C "$r" config include.path ./extra-config
run_git "$r" config --get core.hooksPath
if [[ "$RUN_CODE" -eq 0 && "$RUN_OUT" == "/dev/null" ]]; then
  pass "an include.path that sets core.hooksPath is what git config reports"
else
  fail "an include.path that sets core.hooksPath is what git config reports" \
    "exit $RUN_CODE: $RUN_OUT"
fi

# --- 11. worktrees share the hooks path --------------------------------------
echo "-- worktrees --"

r="$TMP_ROOT/c20"; new_adopted_repo "$r"
git -C "$r" checkout -q -b feat/x
if git -C "$r" worktree add -q "$TMP_ROOT/c20-wt" master 2>/dev/null; then
  stage "$TMP_ROOT/c20-wt" "src/w.js" "from a worktree"
  expect_refused "a commit on master from a linked worktree is refused" "needs a PR" \
    "$TMP_ROOT/c20-wt" commit -m "from a worktree"
else
  fail "a commit on master from a linked worktree is refused" "could not add the worktree"
fi

# #68: git exports GIT_DIR/GIT_INDEX_FILE etc. into a hook run from a linked
# worktree, which used to bind the dispatcher's `git -C "$hook_dir"` questions
# to the WORKTREE's repo while its cwd stayed the main checkout's hooks
# directory, so every tracked .d hook but the managed guard read as untracked
# and never ran. Committing FROM the worktree is what used to trip it.
r="$TMP_ROOT/c20d"; new_adopted_repo "$r"
cat >"$r/.githooks/pre-commit.d/20-probe" <<EOF
#!/usr/bin/env bash
printf 'ran\n' >"\$HOUSE_GITHOOKS_DIR/../probe.marker"
exit 0
EOF
chmod +x "$r/.githooks/pre-commit.d/20-probe"
git -C "$r" add .githooks/pre-commit.d/20-probe
git -C "$r" commit -q -m "probe hook"
git -C "$r" push -q origin master
git -C "$r" checkout -q -b feat/x
if git -C "$r" worktree add -q "$TMP_ROOT/c20d-wt" -b feat/probe master 2>/dev/null; then
  rm -f "$r/probe.marker"
  stage "$TMP_ROOT/c20d-wt" "src/w2.js" "worktree commit exercises a tracked .d hook"
  run_git "$TMP_ROOT/c20d-wt" commit -m "trip the probe"
  if [[ "$RUN_CODE" -ne 0 ]]; then
    fail "issue #68: a tracked .d hook runs from a commit made in a linked worktree" \
      "the commit failed: $RUN_OUT"
  elif [[ ! -f "$r/probe.marker" ]]; then
    fail "issue #68: a tracked .d hook runs from a commit made in a linked worktree" \
      "the marker file was not written: $RUN_OUT"
  elif [[ "$RUN_OUT" == *"not tracked"* ]]; then
    fail "issue #68: a tracked .d hook runs from a commit made in a linked worktree" \
      "stderr still says a tracked hook is not tracked: $RUN_OUT"
  else
    pass "issue #68: a tracked .d hook runs from a commit made in a linked worktree"
  fi
else
  fail "issue #68: a tracked .d hook runs from a commit made in a linked worktree" \
    "could not add the worktree"
fi

# The other half of the same fixture shape: an UNTRACKED .d file is still
# skipped, with the warning, from a commit made in the worktree.
r="$TMP_ROOT/c20e"; new_adopted_repo "$r"
git -C "$r" checkout -q -b feat/x
cat >"$r/.githooks/pre-commit.d/25-untracked" <<EOF
#!/usr/bin/env bash
printf 'ran\n' >"\$HOUSE_GITHOOKS_DIR/../untracked.marker"
exit 0
EOF
chmod +x "$r/.githooks/pre-commit.d/25-untracked"
if git -C "$r" worktree add -q "$TMP_ROOT/c20e-wt" -b feat/untracked master 2>/dev/null; then
  rm -f "$r/untracked.marker"
  stage "$TMP_ROOT/c20e-wt" "src/w3.js" "worktree commit still refuses an untracked hook"
  run_git "$TMP_ROOT/c20e-wt" commit -m "should refuse the untracked hook"
  if [[ "$RUN_CODE" -eq 0 ]]; then
    fail "issue #68: an untracked .d hook still refuses from a linked worktree" \
      "the commit succeeded: $RUN_OUT"
  elif [[ -f "$r/untracked.marker" ]]; then
    fail "issue #68: an untracked .d hook still refuses from a linked worktree" \
      "it ran anyway"
  elif [[ "$RUN_OUT" != *"25-untracked"* || "$RUN_OUT" != *"not tracked"* ]]; then
    fail "issue #68: an untracked .d hook still refuses from a linked worktree" \
      "no warning named it: $RUN_OUT"
  else
    pass "issue #68: an untracked .d hook still refuses from a linked worktree"
  fi
else
  fail "issue #68: an untracked .d hook still refuses from a linked worktree" \
    "could not add the worktree"
fi

# --- 12. the seam the floor cannot see ----------------------------------------
echo "-- documented seams --"

# `git send-pack` writes refs on a remote without ever running pre-push: git
# calls that hook from `git push` only. No hook can close it, so the guard that
# owns pushes has to say in its own header where it IS closed (the PreToolUse
# hook's disable list), rather than leaving the gap unstated.
if grep -q 'send-pack' "$SRC/pre-push.d/10-house-branch"; then
  pass "the pre-push guard's header names the send-pack seam"
else
  fail "the pre-push guard's header names the send-pack seam" \
    "no mention of send-pack in $SRC/pre-push.d/10-house-branch"
fi
fi

if [[ "$HOUSE_TEST_PART" != all ]]; then
  echo "@@PART $TESTS_TOTAL $TESTS_PASSED $TESTS_FAILED $TESTS_SKIPPED"
  [[ "$TESTS_FAILED" -eq 0 ]] || exit 1
  exit 0
fi

echo
printf 'total %d, passed %d, failed %d, skipped %d\n' \
  "$TESTS_TOTAL" "$TESTS_PASSED" "$TESTS_FAILED" "$TESTS_SKIPPED"
[[ "$TESTS_FAILED" -eq 0 ]] || exit 1
exit 0
