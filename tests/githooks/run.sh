#!/usr/bin/env bash
# Real-git tests for the vendored git-hook floor:
# plugins/house/modules/github/files/githooks/**.
#
# A case runs a git command in a throwaway repo whose core.hooksPath points at a
# copy of the vendored hooks, and asserts on git's own exit code and output; where
# git cannot be made to hand a hook the lines a case needs, the hook is fed them.
#
# The reference-transaction cases need git 2.28 or newer, and print SKIP on an
# older one, where that hook does not exist (ADR 0013).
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
ARM="$REPO_ROOT/plugins/house/hooks/arm-git-hooks.sh"
SECRETS_SCAFFOLD="$REPO_ROOT/plugins/house/templates/pre-commit.d/20-secrets"

if [[ ! -d "$SRC" ]]; then
  echo "FATAL: vendored hooks not found at $SRC" >&2
  exit 1
fi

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
git_at_least() { [[ "$GIT_MAJOR" -gt "$1" || ( "$GIT_MAJOR" -eq "$1" && "$GIT_MINOR" -ge "$2" ) ]]; }
RT_SUPPORTED=0
git_at_least 2 28 && RT_SUPPORTED=1
RT_WHY="git $GIT_VERSION has no reference-transaction hook (needs 2.28)"

# --- fixtures ---------------------------------------------------------------

# install_floor <dir> -- the seven vendored files in <dir>/.githooks, executable.
install_floor() {
  local dir="$1" h
  mkdir -p "$dir/.githooks"
  cp "$SRC/house-lib.sh" "$dir/.githooks/house-lib.sh"
  for h in pre-commit pre-push reference-transaction; do
    mkdir -p "$dir/.githooks/$h.d"
    cp "$SRC/$h" "$dir/.githooks/$h"
    cp "$SRC/$h.d/10-house-branch" "$dir/.githooks/$h.d/10-house-branch"
    chmod +x "$dir/.githooks/$h" "$dir/.githooks/$h.d/10-house-branch"
  done
  chmod +x "$dir/.githooks/house-lib.sh"
}

arm() { git -C "$1" config core.hooksPath "$1/.githooks"; }
disarm() { git -C "$1" config --unset core.hooksPath 2>/dev/null || true; }

# unguarded <dir> <git args...> -- one git command with the floor off, to seed a
# state the hooks under test would refuse. It leaves <dir> armed.
unguarded() {
  local dir="$1" rc
  shift
  disarm "$dir"
  git -C "$dir" "$@" >/dev/null 2>&1
  rc=$?
  arm "$dir"
  return $rc
}

sha() { git -C "$1" rev-parse "${2:-HEAD}"; }

# write_manifest <dir> <policy> [carveOuts-json] [names] -- the working-tree
# house.json.
#   policy: pr | direct | none (no house.json) | malformed
#   names:  the protected branches, as the inside of a JSON list
write_manifest() {
  local carveouts="${3:-[]}" names="${4:-\"master\", \"main\"}"
  case "$2" in
    none) rm -f "$1/house.json" ;;
    malformed) printf '{"branchPolicy": "pr",\n' >"$1/house.json" ;;
    *)
      printf '{"branchPolicy": "%s", "protectedBranches": [%s], "carveOuts": %s}\n' \
        "$2" "$names" "$carveouts" >"$1/house.json"
      ;;
  esac
}

# commit_policy <dir> <policy> [names] -- commits that house.json, floor off.
commit_policy() {
  write_manifest "$1" "$2" '[]' "${3:-}"
  unguarded "$1" add -A house.json
  unguarded "$1" commit -m "house.json: $2 ${3:-}"
}

identity() {
  git -C "$1" config user.email test@example.com
  git -C "$1" config user.name "House Floor Test"
  git -C "$1" config commit.gpgsign false
}

# init_repo <dir> -- an empty repo on master: no manifest, no remote, no floor.
init_repo() {
  mkdir -p "$1"
  git -C "$1" init -q
  identity "$1"
  git -C "$1" config advice.detachedHead false
  git -C "$1" checkout -q -b master
}

# new_adopted_repo <dir> [policy] [carveOuts-json] -- a repo on master with
# house.json, a bare origin at <dir>.git that already has master, and the floor
# armed. .githooks is committed, as `house render` leaves it: the dispatchers run
# only the .d files git tracks.
new_adopted_repo() {
  local dir="$1"
  init_repo "$dir"
  write_manifest "$dir" "${2:-pr}" "${3:-[]}"
  install_floor "$dir"
  mkdir -p "$dir/docs" "$dir/src"
  echo doc >"$dir/docs/seed.md"
  echo code >"$dir/src/seed.js"
  git -C "$dir" add -A
  git -C "$dir" commit -q -m seed

  git init -q --bare "$dir.git"
  # Its default HEAD may name a branch nobody pushes, and a clone of it would
  # then check out nothing.
  git -C "$dir.git" symbolic-ref HEAD refs/heads/master
  git -C "$dir" remote add origin "$dir.git"
  git -C "$dir" push -q origin master
  git -C "$dir" fetch -q origin
  git -C "$dir" branch -q --set-upstream-to=origin/master master 2>/dev/null
  arm "$dir"
}

# new_repo <name> [policy] [carveOuts-json] -- the same, and sets `r` to it.
new_repo() {
  r="$TMP_ROOT/$1"
  shift
  new_adopted_repo "$r" "$@"
}

# feature_repo <name> [policy] -- new_repo with feat/x checked out.
feature_repo() {
  new_repo "$@"
  git -C "$r" checkout -q -b feat/x
}

# unpublished_repo <name> [policy] -- feature_repo with one commit on feat/x that
# no remote has, in `tip`.
unpublished_repo() {
  feature_repo "$@"
  commit_file "$r" "src/x.js"
  tip=$(sha "$r")
}

# master_ahead <name> -- new_repo with a commit on master that no remote has.
master_ahead() {
  new_repo "$1"
  stage "$r" "src/local.js"
  unguarded "$r" commit -m "unpushed work on master"
}

# clone_of <dir> <clone-dir> [git clone args...] -- a clone of <dir>'s origin with
# no floor armed. file://, since git ignores --depth and --filter for a path.
clone_of() {
  local dir="$1" clone="$2"
  shift 2
  [[ "$*" == *--filter* ]] && git -C "$dir.git" config uploadpack.allowFilter true
  git clone -q "$@" "file://$dir.git" "$clone" 2>/dev/null
  identity "$clone"
}

# remote_work <clone-name> [branch] [path] [remote] -- lands a commit on `r`'s
# remote the way a merged PR would, through a second clone with no floor, and sets
# `landed` to it.
remote_work() {
  local clone="$TMP_ROOT/$1" branch="${2:-master}"
  clone_of "$r" "$clone"
  git -C "$clone" checkout -q "$branch" 2>/dev/null || git -C "$clone" checkout -q -b "$branch"
  commit_file "$clone" "${3:-src/remote.js}"
  git -C "$clone" push -q "${4:-origin}" "$branch"
  landed=$(sha "$clone")
}

# stage <dir> <path> [content]
stage() {
  mkdir -p "$(dirname "$1/$2")"
  printf '%s\n' "${3:-work}" >"$1/$2"
  git -C "$1" add "$2"
}

# commit_file <dir> <path>
commit_file() {
  stage "$1" "$2"
  git -C "$1" commit -q -m "$2"
}

# put_hook <file> <marker> -- an executable hook that adds its own name to <marker>.
put_hook() {
  printf '#!/usr/bin/env bash\nprintf "%%s\\n" "%s" >>"%s"\n' "${1##*/}" "$2" >"$1"
  chmod +x "$1"
}

# stub <dir> <tool> <sh line> -- a stand-in for <tool>, for a PATH that starts at
# <dir>.
stub() {
  mkdir -p "$1"
  printf '#!/bin/sh\n%s\n' "$3" >"$1/$2"
  chmod +x "$1/$2"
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

# no_files -- nothing under it can write a file, a temporary one of bash's included, and
# no signal ends it for trying: what a full disk does, without root.
# shellcheck disable=SC2329 # named by UNDER
no_files() { trap '' XFSZ; ulimit -f 0; }

# feed <dir> <hook under .githooks> <stdin> [args...] -- one hook, run as git runs
# it. UNDER names a function that its subshell calls first.
UNDER=:
feed() {
  local dir="$1" hook="$2" lines="$3"
  shift 3
  RUN_OUT=$("$UNDER"; cd "$dir" &&printf '%s\n' "$lines" | bash ".githooks/$hook" "$@" 2>&1)
  RUN_CODE=$?
}

# check <label> <detail> -- passes when `held`, the status of the condition before it,
# is 0. It is read once: a check with no condition of its own fails.
held=""
check() {
  if [[ "$held" == 0 ]]; then pass "$1"; else fail "$1" "$2"; fi
  held=""
}

# judge <label> <ok|refused|exit code> [substring] -- the last run_git or feed.
judge() {
  local want="$2"
  case "$want" in
    ok) want=0 ;;
    refused) want=$RUN_CODE; [[ "$want" -ne 0 ]] || want="not 0" ;;
  esac
  [[ "$RUN_CODE" == "$want" && "$RUN_OUT" == *"${3:-}"* ]]; held=$?
  check "$1" "expected $2 naming [${3:-}], got exit $RUN_CODE: $RUN_OUT"
}

# expect_ok <label> <dir> <args...>
expect_ok() {
  local label="$1"
  shift
  run_git "$@"
  judge "$label" ok
}

# expect_refused <label> <substring> <dir> <args...>
expect_refused() {
  local label="$1" want="$2"
  shift 2
  run_git "$@"
  judge "$label" refused "$want"
}

# refused_refs -- the branches the last refusal lists, in its order.
refused_refs() {
  printf '%s\n' "$RUN_OUT" | sed -n 's,^  refs/heads/\([^ ]*\) .*,\1,p' | tr '\n' ' '
}

# expect_armed <label> <dir>
expect_armed() {
  local hp
  hp=$(git -C "$2" config --get core.hooksPath)
  [[ -n "$hp" && "$hp" -ef "$2/.githooks" ]]; held=$?
  check "$1" "core.hooksPath is [$hp]"
}

# expect_child_armed <label> <parent> <child-dir> -- a session started in <parent>.
expect_child_armed() {
  if ! command -v jq >/dev/null 2>&1; then
    skip "$1" "jq is not on PATH, and the session-start path needs it to read the payload"
    return
  fi
  printf '{"cwd": "%s"}\n' "$2" | bash "$ARM" >/dev/null 2>&1
  expect_armed "$1" "$3"
}

if part_on 1; then
echo "=== house git-hook floor: real-git tests ==="
echo "hooks:  $SRC"
echo "git:    $GIT_VERSION (reference-transaction supported: $([[ $RT_SUPPORTED -eq 1 ]] && echo yes || echo no))"
echo

# --- 1. pre-commit ----------------------------------------------------------
echo "-- pre-commit --"

new_repo c01
stage "$r" "src/a.js"
expect_refused "commit on master is refused" "needs a PR" "$r" commit -m "on master"
git -C "$r" checkout -q -b feat/x
expect_ok "commit on feat/x passes" "$r" commit -m "on a feature branch"

# --- 2. carve-outs ----------------------------------------------------------
echo "-- carve-outs --"

new_repo c02 pr '["docs/*"]'
stage "$r" "docs/a.md"
expect_ok "carve-out: commit on master touching only docs/ passes" "$r" commit -m "docs only"
stage "$r" "docs/b.md"
stage "$r" "src/b.js"
expect_refused "carve-out: one uncarved path refuses the whole commit" "needs a PR" \
  "$r" commit -m "docs and src"

new_repo c03 pr '["docs/*"]'
expect_refused "carve-out: an empty commit on master is refused" "needs a PR" \
  "$r" commit --allow-empty -m "empty"

# A move is a delete and an add, so the path it left has to be carved out too. `copies`
# is the widest rename detection a person's own config can ask for.
new_repo c1094 pr '["docs/*"]'
git -C "$r" config diff.renames copies
git -C "$r" mv docs/seed.md docs/moved.md
expect_ok "carve-out: a commit moving a file inside docs/ passes" "$r" commit -m "move inside docs"
expect_ok "carve-out: a push of that move passes" "$r" push -q origin master
git -C "$r" mv src/seed.js docs/seed.js
expect_refused "carve-out: pre-commit refuses a move from src/ into docs/" \
  "house pre-commit: refusing" "$r" commit -m "move into docs"
if [[ "$RT_SUPPORTED" -eq 1 ]]; then
  expect_refused "carve-out: reference-transaction refuses that move with pre-commit skipped" \
    "house reference-transaction: refusing" "$r" commit --no-verify -m "move into docs"
else
  skip "carve-out: reference-transaction refuses a move from src/ into docs/" "$RT_WHY"
fi
unguarded "$r" commit -m "move into docs"
expect_refused "carve-out: pre-push refuses a move from src/ into docs/" \
  "house pre-push: refusing" "$r" push origin master

# What the list of changed paths has to survive (#1096): a name git quotes, a kind of
# change, the person's own diff settings, a git that fails. Each hook is fed what is
# staged in `r`, the last two as a commit on no branch, so that none of them has to let
# the one before it through.
each_hook() { # <label> <ok|refused>
  local old new hook
  old=$(sha "$r")
  new=$(git -C "$r" commit-tree "$(git -C "$r" write-tree)" -p HEAD -m "$1")
  for hook in pre-commit pre-push reference-transaction; do
    case "$hook" in
      pre-commit) feed "$r" "$hook" "" ;;
      pre-push) feed "$r" "$hook" "refs/heads/x $new refs/heads/master $old" origin "$r.git" ;;
      *) feed "$r" "$hook" "$old $new refs/heads/master" prepared ;;
    esac
    if [[ "$2" == ok ]]; then
      judge "carve-out, $hook: $1 passes" ok
    else
      judge "carve-out, $hook: $1 is refused" 1 "house $hook: refusing"
    fi
  done
}

new_repo c1096 pr '["docs/*"]'
stage "$r" $'docs/caf\303\251.md'
each_hook "a non-ASCII name in docs/" ok
stage "$r" 'docs/a"b.md'
stage "$r" $'docs/a\nb.md'
each_hook "a quote and a newline in names in docs/" ok
stage "$r" $'src/a\ndocs/b.md'
# Unchanged, like the pre-push and reference-transaction halves of the next one.
each_hook "a name in src/ with a newline before docs/" refused

new_repo c1096-type pr '["docs/*"]'
stage "$r" "docs/a.md"
ln -sf ../docs/a.md "$r/src/seed.js"
git -C "$r" add src
each_hook "a file in src/ that becomes a symlink" refused

for hidden in config .gitmodules; do
  new_repo "c1096-$hidden" pr '["docs/*"]'
  printf '[submodule "mod"]\n\tpath = mod\n\turl = ./mod\n' >"$r/.gitmodules"
  if [[ "$hidden" == config ]]; then
    git -C "$r" config diff.ignoreSubmodules all
  else
    printf '\tignore = all\n' >>"$r/.gitmodules"
  fi
  git -C "$r" add .gitmodules
  git -C "$r" update-index --add --cacheinfo "160000,$(printf '%040d' 1),mod"
  unguarded "$r" commit -m "a submodule"
  git -C "$r" update-index --cacheinfo "160000,$(printf '%040d' 2),mod"
  stage "$r" "docs/a.md"
  each_hook "a submodule that moves, hidden by $hidden," refused
done

new_repo c1096-fails pr '["docs/*"]'
stage "$r" "docs/a.md"
stub "$TMP_ROOT/c1096-bin" git "for a in \"\$@\"; do case \"\$a\" in diff|diff-index|diff-tree) printf 'docs/a.md\\0'; exit 128 ;; esac; done; exec '$(command -v git)' \"\$@\""
each_hook "the control for the next case" ok
PATH="$TMP_ROOT/c1096-bin:$PATH" each_hook "a docs/ change that git fails to list to the end" refused

# Answered right before #1096 too. A sparse index holds a folder outside the cone as one
# entry, and what is staged there has to be listed file by file all the same.
if git_at_least 2 35; then
  for c in "docs/x/r.md ok *.md" "src/gen/1.js refused docs/*\", \"*/gen"; do
    read -r path want globs <<<"$c"
    new_repo "c1096-sparse-$want" pr "[\"$globs\"]"
    mkdir "$r/in"
    stage "$r" "in/a"
    unguarded "$r" commit -m "a folder for the cone"
    stage "$r" "$path"
    unguarded "$r" commit -m "$path"
    git -C "$r" sparse-checkout set --cone --sparse-index in .githooks 2>/dev/null
    unguarded "$r" reset -q --soft HEAD~1
    grep -qx "${path%%/*}/" <<<"$(git -C "$r" ls-files --sparse)"; held=$?
    check "carve-out: the fixture's index holds ${path%%/*}/ as one entry" "$(git -C "$r" ls-files --sparse)"
    each_hook "$path, staged in a sparse index," "$want"
  done
else
  skip "carve-out: what is staged in a sparse index" "git $GIT_VERSION cannot show one (ls-files --sparse needs 2.35)"
fi

# Answered right before #1096 too: git commits nothing of a file added with -N.
new_repo c1096-intent pr '["docs/*"]'
stage "$r" "docs/a.md"
echo new >"$r/src/new.js"
git -C "$r" add -N src/new.js
each_hook "a docs/ change beside a src/ file added with -N" ok

# These answers are older than #1096 and stay: git hands pre-commit an index of its own
# for -a and for a path, and a first commit has no HEAD.
new_repo c1096-same pr '["docs/*"]'
printf 'more\n' >>"$r/docs/seed.md"
expect_ok "carve-out, unchanged: commit -a of docs/ passes" "$r" commit -a -m "docs"
printf 'more\n' >>"$r/docs/seed.md"
printf 'more\n' >>"$r/src/seed.js"
expect_ok "carve-out, unchanged: commit <path> in docs/ passes beside an edit in src/" \
  "$r" commit -m "docs" docs/seed.md
expect_refused "carve-out, unchanged: commit -a of src/ is refused" "house pre-commit: refusing" \
  "$r" commit -a -m "src"
expect_refused "carve-out, unchanged: --amend with nothing staged is refused" "house pre-commit: refusing" \
  "$r" commit --amend -m "again"
for first in docs/a.md src/a.js; do
  r="$TMP_ROOT/c1096-first-${first%%/*}"
  init_repo "$r"
  write_manifest "$r" pr '["docs/*"]'
  install_floor "$r"
  arm "$r"
  stage "$r" "$first"
done
expect_ok "carve-out, unchanged: a first commit of docs/ passes" "$TMP_ROOT/c1096-first-docs" commit -m "first"
expect_refused "carve-out, unchanged: a first commit of src/ is refused" "house pre-commit: refusing" \
  "$TMP_ROOT/c1096-first-src" commit -m "first"

# --- 2b. no temporary file ----------------------------------------------------
echo "-- no temporary file --"

# bash keeps a here-document in a temporary file, and a loop over one it could not write
# never runs (#1098). Bash 5.1 and newer do so only past 64 KB, so what a hook reads here
# is longer: the house.json on master for pre-commit, the lines git hands the other two,
# from a checkout with no house.json, so that nothing else can stop them.
new_repo c1098
git -C "$r" checkout -q -b bare
commit_policy "$r" none
git -C "$r" checkout -q master
write_manifest "$r" pr "[\"$(printf '%070000d' 0)\"]"
git -C "$r" add house.json
unguarded "$r" commit -m "a long house.json"
long=$(sha "$r")
stage "$r" "src/b.js"
new=$(git -C "$r" commit-tree "$(git -C "$r" write-tree)" -p HEAD -m "src")
zero=$(printf '%040d' 0)
pushed="" moved=""
for ((i = 1000; i < 1700; i++)); do
  pushed+=$'\n'"refs/tags/v$i $new refs/tags/v$i $zero"
  moved+=$'\n'"$zero $new refs/tags/v$i"
done
for hook in pre-commit pre-push reference-transaction; do
  args=() lines="" tags=""
  case "$hook" in
    pre-push)
      git -C "$r" symbolic-ref HEAD refs/heads/bare; rm "$r/house.json"
      args=(origin "$r.git") tags="$pushed" lines="refs/heads/x $new refs/heads/master $long$tags" ;;
    reference-transaction)
      args=(prepared) tags="$moved" lines="$long $new refs/heads/master$tags" ;;
  esac
  feed "$r" "$hook" "$lines" ${args[@]+"${args[@]}"}
  judge "$hook, the control: a change to master is refused as such" 1 "house $hook: refusing"
  UNDER=no_files feed "$r" "$hook" "$lines" ${args[@]+"${args[@]}"}
  judge "$hook refuses when bash cannot write a temporary file" 1 "could not write a temporary file"
  [[ -n "$tags" ]] || continue
  UNDER=no_files feed "$r" "$hook" "${tags#?}" "${args[@]}"
  judge "$hook, unchanged: what touches no branch passes all the same" ok
done

# --- 3. pre-push ------------------------------------------------------------
echo "-- pre-push --"

unpublished_repo c04
expect_ok "push a feature branch passes" "$r" push -q origin feat/x
expect_refused "push HEAD:master from a feature branch is refused" "needs a PR" \
  "$r" push origin HEAD:master
# A freshly adopted repo has to be able to publish its protected branch once.
expect_ok "creating a protected branch the remote does not have yet passes" \
  "$r" push -q origin feat/x:refs/heads/main

# Ahead of the remote, since with nothing to push git never calls pre-push.
master_ahead c05
expect_refused "push master from master is refused" "needs a PR" "$r" push origin master
expect_refused "deleting master on the remote is refused" "needs a PR" \
  "$r" push origin --delete master
git -C "$r" tag v1.0.0
expect_ok "push --tags from master passes" "$r" push -q --tags

# #1073: git hands the hook the source as it was typed, which may hold spaces, so the
# other three fields are read from the right. Fed on stdin: no push is run.
new_repo c1073
landed=$(sha "$r")
zero=0000000000000000000000000000000000000000
spaced="HEAD^{/fix the thing}"
git -C "$r" checkout -q -b rel
commit_policy "$r" direct
direct=$(sha "$r")
push_line() { feed "$r" pre-push.d/10-house-branch "$1" origin; }
push_line "$spaced $direct refs/heads/main $landed"
judge "c1073: a source with spaces pushed to main is refused" 1 "refs/heads/main (from $spaced)"
push_line "$spaced $direct refs/heads/topic $landed"
judge "c1073: a source with spaces pushed to a topic branch passes" 0
push_line "(delete) $zero refs/heads/main $landed"
judge "c1073: deleting main is still refused" 1 "refs/heads/main (deleting a protected branch)"
# The manifests are asked for in one batch before the lines are judged. Were that pass to
# skip the spaced line, it would take the next line's answers, here a direct manifest.
push_line "$spaced $direct refs/heads/main $landed
refs/heads/rel $direct refs/heads/rel $direct"
judge "c1073: a spaced source is judged by its own remote commit, not the next line's" \
  1 "refs/heads/main (from $spaced)"

# --- 5. the dispatcher ------------------------------------------------------
echo "-- dispatcher --"

feature_repo c07
put_hook "$r/.githooks/pre-commit.d/50-marker" "$r/marker.txt"
chmod -x "$r/.githooks/pre-commit.d/50-marker"
put_hook "$r/.githooks/pre-commit.d/90-skipme.disabled" "$r/disabled-marker.txt"
git -C "$r" add .githooks
stage "$r" "src/d.js"
run_git "$r" commit -m "dispatch"
[[ "$RUN_CODE" -eq 0 && -f "$r/marker.txt" ]]; held=$?
check "a non-executable .d hook still runs" "exit $RUN_CODE: $RUN_OUT"
[[ "$RUN_OUT" == *"50-marker"* && "$RUN_OUT" == *"chmod +x"* ]]; held=$?
check "the dispatcher warns by name about the non-executable hook" "$RUN_OUT"
[[ ! -f "$r/disabled-marker.txt" ]]; held=$?
check "a .disabled hook is skipped" "it ran anyway"

stub "$r/.githooks/pre-commit.d" 60-fail "echo 'sixty says no' >&2; exit 3"
git -C "$r" add .githooks
stage "$r" "src/e.js"
expect_refused "a .d hook exiting non-zero stops the commit, and its stderr shows" \
  "sixty says no" "$r" commit -m "dispatch again"

# In name order alone a `00-` hook would run first, and could delete the guard
# behind it.
new_repo c07b
for n in 00-mine 20-after; do put_hook "$r/.githooks/pre-commit.d/$n" "$r/order.log"; done
git -C "$r" add .githooks
stage "$r" "src/o.js"
run_git "$r" commit -m "ordering"
[[ "$RUN_CODE" -ne 0 && ! -e "$r/order.log" ]]; held=$?
check "the branch guard runs before an unmanaged 00- hook" \
  "exit $RUN_CODE, ran: $(cat "$r/order.log" 2>/dev/null) -- $RUN_OUT"
git -C "$r" checkout -q -b feat/x
run_git "$r" commit -m "ordering on a feature branch"
[[ "$RUN_CODE" -eq 0 && "$(tr '\n' ' ' <"$r/order.log")" == "00-mine 20-after " ]]; held=$?
check "the other .d hooks still run in name order" \
  "exit $RUN_CODE, ran: $(cat "$r/order.log" 2>/dev/null) -- $RUN_OUT"

# --- 5b. only tracked .d files run -------------------------------------------
echo "-- tracked .d files --"

# A .d file git does not have, or that .gitignore excludes even when it is
# force-added, is one nobody reviewed. One of them refuses the whole commit, every
# offender is named, and no hook beside it runs.
feature_repo c07c
for n in 00-mine 30-ignored 40-tracked; do put_hook "$r/.githooks/pre-commit.d/$n" "$r/$n.ran"; done
printf '.githooks/pre-commit.d/30-ignored\n' >>"$r/.gitignore"
git -C "$r" add .gitignore .githooks/pre-commit.d/40-tracked
git -C "$r" add -f .githooks/pre-commit.d/30-ignored
stage "$r" "src/t.js"
run_git "$r" commit -m "tracked hooks only"
judge "an untracked or git-ignored .d hook refuses the commit" refused
[[ ! -f "$r/40-tracked.ran" ]]; held=$?
check "a tracked hook does not get to mark success beside a refused one" "it ran anyway"
[[ ! -f "$r/00-mine.ran" && "$RUN_OUT" == *"00-mine"* && "$RUN_OUT" == *"not tracked"* ]]; held=$?
check "an untracked .d hook does not run" "it ran, or no warning named it: $RUN_OUT"
[[ ! -f "$r/30-ignored.ran" && "$RUN_OUT" == *"30-ignored"* && "$RUN_OUT" == *"git-ignored"* ]]; held=$?
check "a git-ignored .d hook does not run" "it ran, or no warning named it: $RUN_OUT"

# Each dispatcher carries its own copy of that rule.
unpublished_repo c07e
put_hook "$r/.githooks/pre-push.d/00-mine" "$r/push-hook.ran"
run_git "$r" push origin feat/x
[[ "$RUN_CODE" -ne 0 && ! -f "$r/push-hook.ran" && "$RUN_OUT" == *"00-mine"* && "$RUN_OUT" == *"not tracked"* ]]; held=$?
check "pre-push refuses an untracked .d hook too" "exit $RUN_CODE: $RUN_OUT"

# git quotes such a path with octal escapes by default.
feature_repo c07f
put_hook "$r/.githooks/pre-commit.d/30-café" "$r/cafe.ran"
git -C "$r" add .githooks
stage "$r" "src/u.js"
run_git "$r" commit -m "non-ascii hook name"
[[ "$RUN_CODE" -eq 0 && -f "$r/cafe.ran" ]]; held=$?
check "a tracked .d hook with a non-ASCII name runs" "exit $RUN_CODE: $RUN_OUT"

# The managed guard is exempt, so `git rm --cached` cannot switch the floor off.
new_repo c07d
git -C "$r" rm -r -q --cached .githooks >/dev/null 2>&1
stage "$r" "src/g.js"
expect_refused "the managed guard runs even when .githooks is untracked" \
  "house pre-commit" "$r" commit -m "guard untracked"

# --- 6. manifest handling ---------------------------------------------------
echo "-- manifest --"

new_repo c08 none
stage "$r" "src/a.js"
expect_ok "no house.json: a commit on master passes (fail open)" "$r" commit -m "no manifest"

new_repo c10 malformed
stage "$r" "src/a.js"
expect_refused "malformed house.json: a commit on master is refused, naming the file" \
  "house.json" "$r" commit -m "malformed"

# --- 7. no jq, no node ------------------------------------------------------
echo "-- json readers --"

# make_path_dir <dir> <tool...> -- a PATH holding only the named tools.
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
make_path_dir "$TMP_ROOT/bin-bare" "${BASE_TOOLS[@]}"

if command -v node >/dev/null 2>&1; then
  new_repo c11
  make_path_dir "$TMP_ROOT/bin-node" "${BASE_TOOLS[@]}" node
  stage "$r" "src/a.js"
  PATH="$TMP_ROOT/bin-node" expect_refused "jq absent, node present: the floor still enforces" \
    "needs a PR" "$r" commit -m "node only"
else
  skip "jq absent, node present: the floor still enforces" "node is not on PATH"
fi

new_repo c12
stage "$r" "src/a.js"
PATH="$TMP_ROOT/bin-bare" expect_refused "neither jq nor node: the floor refuses and names the fix" \
  "neither jq nor node" "$r" commit -m "no reader"
# A harness that runs git with a narrower PATH than the user's shell lands here
# with jq installed.
[[ "$RUN_OUT" == *"ran with PATH="*"$TMP_ROOT/bin-bare;"* ]]; held=$?
check "neither jq nor node: the refusal prints the PATH the hook saw" "$RUN_OUT"

label="neither jq nor node: a worktree add on a new branch is refused, naming the PATH"
if [[ "$RT_SUPPORTED" -eq 1 ]]; then
  new_repo c12b
  PATH="$TMP_ROOT/bin-bare" run_git "$r" worktree add -b feat-no-reader "$TMP_ROOT/c12b-wt"
  [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"ran with PATH="* ]] \
    && ! git -C "$r" rev-parse --verify --quiet refs/heads/feat-no-reader >/dev/null; held=$?
  check "$label" "exit $RUN_CODE: $RUN_OUT"
else
  skip "$label" "$RT_WHY"
fi

fi
if part_on 2; then
# --- 8. reference-transaction ------------------------------------------------
echo "-- reference-transaction --"

if [[ "$RT_SUPPORTED" -ne 1 ]]; then
  skip "reference-transaction: every case of this section" "$RT_WHY"
else
  unpublished_repo c13
  git -C "$r" checkout -q master
  expect_refused "a merge commit on master is refused" "no remote has" \
    "$r" merge --no-ff -m "merge feat/x" feat/x

  # --no-verify skips pre-commit; it does not skip the ref transaction.
  new_repo c14
  expect_refused "commit --amend --no-verify on master is refused" "no remote has" \
    "$r" commit --amend --no-verify -m "amended seed"

  new_repo c15
  git -C "$r" checkout -q -b feat/x
  stage "$r" "src/p.js" "pick me"
  git -C "$r" commit -q -m "pick me"
  pick=$(git -C "$r" rev-parse HEAD)
  git -C "$r" checkout -q master
  expect_refused "a cherry-pick onto master is refused" "no remote has" "$r" cherry-pick "$pick"

  master_ahead c16
  expect_ok "reset --hard origin/master is allowed" "$r" reset --hard origin/master

  new_repo c17
  remote_work c17-clone
  expect_ok "a fetch is allowed" "$r" fetch -q origin
  run_git "$r" pull -q --ff-only
  # With nothing to pull, `pull --ff-only` exits 0 and moves nothing.
  [[ "$RUN_CODE" -eq 0 && -f "$r/src/remote.js" ]]; held=$?
  check "a fast-forward pull on master is allowed" "exit $RUN_CODE: $RUN_OUT"

  feature_repo c18
  expect_ok "deleting the local master branch is allowed" "$r" branch -D master

  unpublished_repo c19
  expect_refused "update-ref moving master to an unpublished commit is refused" \
    "no remote has" "$r" update-ref refs/heads/master "$tip"

  # git rewrites a ref to its own value all the time (pack-refs, gc, stash, a
  # no-op `branch -f`). That moves nothing, however far ahead the branch is.
  master_ahead c21
  expect_ok "pack-refs --all with master ahead of the remote is allowed" \
    "$r" pack-refs --all
  expect_ok "reset --hard HEAD with master ahead of the remote is allowed" \
    "$r" reset --hard HEAD
  git -C "$r" checkout -q -b feat/x
  expect_ok "worktree add on a protected branch ahead of the remote is allowed" \
    "$r" worktree add -q "$TMP_ROOT/c21-wt" master

  # Where one transaction publishes the remote-tracking ref too, the remote has the
  # commit. Before 2.51.0 (git 0e358de64, "fetch: use batched reference updates") a
  # fetch commits each ref on its own, master first, so the hook cannot see that.
  feature_repo c23
  remote_work c23-clone
  before=$(sha "$r" master)
  run_git "$r" fetch origin master:master
  if git_at_least 2 51; then
    label="fetch origin master:master is allowed and moves master"
  else
    [[ "$RUN_CODE" -ne 0 && "$RUN_OUT" == *"house reference-transaction"* && "$(sha "$r" master)" == "$before" ]]; held=$?
    check "fetch origin master:master is refused and master stays put on git before 2.51" "exit $RUN_CODE: $RUN_OUT"
    label="fetch --atomic origin master:master is allowed and moves master"
    run_git "$r" fetch --atomic origin master:master
  fi
  [[ "$RUN_CODE" -eq 0 && "$(sha "$r" master)" == "$landed" ]]; held=$?
  check "$label" "exit $RUN_CODE, master at $(sha "$r" master): $RUN_OUT"

  # origin/master made to READ as a child of the unpublished commit, so an ancestry
  # walk that follows replace refs finds it there.
  unpublished_repo c32
  commit_file "$r" "src/child.js"
  git -C "$r" replace -f "$(sha "$r" origin/master)" HEAD
  expect_refused "a replace ref cannot make an unpublished commit look published" \
    "no remote has" "$r" update-ref refs/heads/master "$tip"
fi

# --- #967: where core.ignorecase is true, two spellings are one ref ---------
# The guards are fed on stdin, so no case needs a case-folding filesystem.
echo "-- core.ignorecase (#967) --"
new_repo c967
remote_work c967-clone
git -C "$r" fetch -q origin
published=$(sha "$r" origin/master)
base=$(sha "$r" master)
git -C "$r" checkout -q -b feat/x
commit_file "$r" "src/ic.js"
unpublished=$(sha "$r")
zero=0000000000000000000000000000000000000000
to_unpublished="$zero $unpublished refs/heads/MASTER"

rt() { feed "$r" reference-transaction.d/10-house-branch "$1" prepared; }
pre_commit() { feed "$r" pre-commit.d/10-house-branch ""; }
push_master() { feed "$r" pre-push.d/10-house-branch "refs/heads/feat/x $unpublished refs/heads/MASTER $base" origin; }

git -C "$r" config --unset core.ignorecase 2>/dev/null
rt "$to_unpublished"
judge "c967: with core.ignorecase unset, MASTER is its own new branch" 0
git -C "$r" config core.ignorecase false
rt "$to_unpublished"
judge "c967: with core.ignorecase false, MASTER is its own new branch" 0

git -C "$r" config core.ignorecase true
rt "$to_unpublished"
judge "c967: moving MASTER to an unpublished commit moves master and is refused" \
  1 "refs/heads/MASTER -> $unpublished"
rt "$zero $published refs/heads/Master"
judge "c967: moving Master to the commit origin/master has passes" 0
rt "$zero $base refs/heads/Master"
judge "c967: writing Master at master's own commit moves nothing" 0
rt "$zero $unpublished refs/heads/Feat/New"
judge "c967: an unprotected name in another case still passes" 0

# A checkout of MASTER on a folding filesystem leaves HEAD spelled that way.
git -C "$r" symbolic-ref HEAD refs/heads/MASTER
pre_commit
judge "c967: pre-commit refuses a commit with HEAD spelled MASTER" 1 "needs a PR"
push_master
judge "c967: pre-push refuses an update of MASTER" 1 "refs/heads/MASTER"
git -C "$r" config core.ignorecase false
pre_commit
judge "c967: with core.ignorecase false, pre-commit leaves MASTER alone" 0
push_master
judge "c967: with core.ignorecase false, pre-push leaves MASTER alone" 0

# #982: the proof that a remote has the commit is read without case too. While
# core.ignorecase is false, MASTER on a remote says nothing about master.
git -C "$r" symbolic-ref HEAD refs/heads/feat/x
rt "$zero $unpublished refs/heads/master
$zero $unpublished refs/remotes/origin/MASTER"
judge "c982: with core.ignorecase false, a fetch of MASTER does not publish master" 1 "no remote has"
git -C "$r" update-ref refs/remotes/other/MASTER "$unpublished"
rt "$zero $unpublished refs/heads/master"
judge "c982: with core.ignorecase false, other/MASTER does not publish master" 1 "no remote has"
git -C "$r" update-ref -d refs/remotes/other/MASTER

unguarded "$r" branch -M master MASTER
git -C "$r" config core.ignorecase true
[[ "$(git -C "$r" for-each-ref --format='%(refname)' --ignore-case refs/heads/master)" == refs/heads/MASTER ]]; held=$?
check "c982: the fixture lists MASTER and no master" "$(git -C "$r" for-each-ref refs/heads/)"
rt "$zero $published refs/heads/MASTER"
judge "c982: with only MASTER listed, a fast-forward to origin/master passes" 0
rt "$to_unpublished"
judge "c982: with only MASTER listed, an unpublished commit is refused" 1 "no remote has"
rt "$to_unpublished
$zero $unpublished refs/remotes/origin/master"
judge "c982: a fetch that publishes origin/master in the same transaction moves MASTER" 0
rt "$to_unpublished
$zero $published refs/remotes/origin/master"
judge "c982: a fetch that publishes another commit does not vouch for this one" 1 "no remote has"

# --- 8b. reference-transaction: a moved ref's unreadable manifest, and cost ---
echo "-- reference-transaction: fallback and cost (ADR 0027) --"

if [[ "$RT_SUPPORTED" -ne 1 ]]; then
  skip "reference-transaction, fallback and cost: every case of this section" "$RT_WHY"
else
  # From an unreadable HEAD every branch move is refused, so these fixtures move
  # with the floor off.
  feature_repo c46
  commit_policy "$r" malformed
  unguarded "$r" checkout -q -f master
  expect_ok "c46: from a readable HEAD, an unprotected branch with an unreadable house.json moves" \
    "$r" branch -f feat/x master
  git -C "$r" checkout -q -b feat/bad
  commit_policy "$r" malformed
  unguarded "$r" branch -q feat/other master
  expect_refused "c46: from an unreadable HEAD, every branch move is still refused" \
    "house.json" "$r" branch -f feat/other feat/bad

  # HEAD may add protected names, never loosen the policy.
  feature_repo c49
  git -C "$r" branch -q release master
  commit_policy "$r" pr '"main", "release"'
  expect_refused "c49: a branch only HEAD's house.json protects cannot move onto a commit no remote has" \
    "no remote has" "$r" branch -f release feat/x
  feature_repo c49b
  commit_policy "$r" pr '"main", "release"'
  git -C "$r" branch -q release
  git -C "$r" checkout -q -b feat/d master
  commit_policy "$r" direct '"main", "release"'
  expect_refused "c49: a direct HEAD does not loosen a branch whose own commit says pr and lists it" \
    "no remote has" "$r" branch -f release feat/d

  # A house.json that exists and cannot be read gets the strict default, never
  # HEAD's policy, which the committer controls.
  new_repo c50
  commit_policy "$r" malformed
  unguarded "$r" checkout -q -b feat/d
  commit_policy "$r" direct
  expect_refused "c50: a direct HEAD cannot move a protected branch whose own house.json is unreadable" \
    "no remote has" "$r" branch -f master feat/d
  new_repo c50b
  unguarded "$r" checkout -q -b release
  commit_policy "$r" malformed
  unguarded "$r" checkout -q -f -b feat/x master
  commit_policy "$r" pr '"main", "release"'
  expect_refused "c50: a branch only HEAD protects, with an unreadable house.json of its own, cannot move" \
    "no remote has" "$r" branch -f release feat/x

  # Each line is decided by its own branch's manifest: rel's says pr and x1's says
  # direct, so a hook that reused one reading for both gets one of them wrong.
  new_repo c55
  for b in "rel pr" "x1 direct"; do
    unguarded "$r" checkout -q -b "${b% *}" master
    commit_policy "$r" "${b#* }" '"main", "rel", "x1"'
  done
  unguarded "$r" checkout -q -b feat/x master
  commit_file "$r" "src/x.js"
  tip=$(sha "$r")
  fwd="update refs/heads/rel $tip"
  rev="update refs/heads/x1 $tip"
  for order in fwd rev; do
    lines="$fwd"$'\n'"$rev"
    [[ "$order" == rev ]] && lines="$rev"$'\n'"$fwd"
    run_git "$r" update-ref --stdin <<<"$lines"
    [[ "$RUN_CODE" -ne 0 && "$(refused_refs)" == "rel " ]]; held=$?
    check "c55: a two-branch transaction ($order order) refuses rel by its own manifest and not x1 by its own" \
      "exit $RUN_CODE: $RUN_OUT"
  done

  # A line the hook never decided is one it never refused, so a `sort` that fails
  # must refuse.
  unpublished_repo c56
  git -C "$r" branch -q feat/y master
  stub "$TMP_ROOT/c56-bin" sort "exit 1"
  expect_ok "c56: with a working sort, the unprotected move is allowed" \
    "$r" branch -f feat/y feat/x
  unguarded "$r" branch -f feat/y master
  PATH="$TMP_ROOT/c56-bin:$PATH" expect_refused "c56: with a sort that fails, the hook refuses rather than leave the move undecided" \
    "refusing rather than guessing" "$r" branch -f feat/y feat/x

  # The lines are decided in the order of their manifests' blob ids. In both input
  # orders, so a hook that printed in that order gets one of them wrong.
  new_repo c57
  for b in p1 p2; do
    git -C "$r" checkout -q -b "$b" master
    commit_policy "$r" pr "\"main\", \"$b\""
  done
  git -C "$r" checkout -q -b feat/x master
  commit_file "$r" "src/x.js"
  tip=$(sha "$r")
  for order in "p1 p2" "p2 p1"; do
    run_git "$r" update-ref --stdin <<<"$(for b in $order; do echo "update refs/heads/$b $tip"; done)"
    [[ "$RUN_CODE" -ne 0 && "$(refused_refs)" == "$order " ]]; held=$?
    check "c57: refusals print in the transaction's order ($order)" "exit $RUN_CODE: $RUN_OUT"
  done

  # Partial clones, offline. A manifest git can name and cannot read is unreadable,
  # not absent, so it gets the strict default and never HEAD's reading. HEAD is dev,
  # whose house.json says `direct`; master's says `pr` and was never fetched. A
  # treeless clone lacks even the tree that names it.
  new_repo c58
  git -C "$r" checkout -q -b rel
  commit_policy "$r" pr '"main", "rel"'
  git -C "$r" checkout -q -b dev master
  commit_policy "$r" direct
  git -C "$r" push -q origin rel dev
  partial="$TMP_ROOT/c58-partial"
  clone_of "$r" "$partial" --filter=blob:none -b dev
  for b in master rel; do git -C "$partial" branch -q --no-track "$b" "origin/$b"; done
  git -C "$partial" cat-file blob rel:house.json >/dev/null 2>&1 # fetched, so local
  commit_file "$partial" "src/x.js"
  bare="$TMP_ROOT/c58-bare"
  clone_of "$r" "$bare" --no-checkout --filter=blob:none
  install_floor "$bare"
  treeless="$TMP_ROOT/c58-treeless"
  clone_of "$r" "$treeless" --filter=tree:0 -b dev
  git -C "$treeless" branch -q --no-track master origin/master
  commit_file "$treeless" "src/x.js"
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
  # Between cases master goes back, since a hook that let a move through would leave
  # it on the target.
  expect_refused "c58: offline, a branch whose house.json blob was never fetched is not judged by a direct HEAD" \
    "no remote has" "$partial" branch -f master dev
  unguarded "$partial" branch -f master origin/master
  tip=$(sha "$partial" dev)
  run_git "$partial" update-ref --stdin <<<"update refs/heads/master $tip
update refs/heads/rel $tip"
  judge "c58: offline, one unfetched house.json does not hide the readable one of a later line" \
    refused "refs/heads/rel ->"
  expect_refused "c58: offline from its promisor, a push over a remote commit whose house.json was never fetched is not judged by a direct HEAD" \
    "house pre-push: refusing" "$partial" push --force "$TMP_ROOT/c58-other.git" dev:refs/heads/master
  tip=$(git -C "$bare" commit-tree -p HEAD -m unpublished "HEAD^{tree}")
  expect_refused "c58: offline, a HEAD whose own house.json was never fetched refuses rather than read as not adopted" \
    "cannot be read" "$bare" update-ref refs/heads/master "$tip"
  expect_refused "c58: offline and treeless, a branch whose tree was never fetched is not judged by a direct HEAD" \
    "no remote has" "$treeless" branch -f master dev
  unguarded "$treeless" branch -f master origin/master
  GIT_NO_LAZY_FETCH=1 expect_refused "c58: nor with git's lazy fetching off, where the tree reads as holding no house.json" \
    "no remote has" "$treeless" branch -f master dev
  unguarded "$treeless" branch -f master origin/master
  unguarded "$treeless" checkout -q bare-dev
  expect_refused "c58: offline and treeless, a HEAD with no house.json does not fail a branch open" \
    "no remote has" "$treeless" branch -f master bare-dev
  # pre-push asks for every manifest in one git process, which dies on the first one
  # it cannot fetch.
  expect_refused "c58: offline, one unfetched house.json does not hide the readable one of a later push line" \
    "refs/heads/rel (" "$partial" push --force "$TMP_ROOT/c58-other.git" dev:refs/heads/master dev:refs/heads/rel

  # The same for an `awk` that fails (#904). Where this guard has no say, it refuses
  # nothing. c56's first case is the control.
  new_adopted_repo "$TMP_ROOT/c59n" none
  unpublished_repo c59
  stub "$TMP_ROOT/c59-bin" awk "exit 1"
  no_awk="$TMP_ROOT/c59-bin:$PATH"
  PATH="$no_awk" expect_refused "c59: with an awk that fails, the hook refuses rather than allow a move it did not read" \
    "refusing rather than guessing" "$r" branch -f master feat/x
  PATH="$no_awk" expect_ok "c59: with an awk that fails, a repo with no house.json is not refused" \
    "$TMP_ROOT/c59n" branch new-branch
  init_repo "$TMP_ROOT/c59-unborn"
  install_floor "$TMP_ROOT/c59-unborn"
  arm "$TMP_ROOT/c59-unborn"
  PATH="$no_awk" expect_ok "c59: with an awk that fails, a repo with no commit and no house.json is not refused" \
    "$TMP_ROOT/c59-unborn" commit -q --allow-empty -m first
  # A relative GIT_DIR names nothing from a work tree elsewhere, so the manifest
  # reads failed there and read as "no house.json" (#913, #916).
  git -C "$TMP_ROOT/c59n" checkout -q -b feat/x
  commit_file "$TMP_ROOT/c59n" "src/x.js"
  mkdir -p "$TMP_ROOT/c59-tree"
  # c59_move <repo name>: moves its master to feat/x through a relative GIT_DIR.
  c59_move() {
    RUN_OUT=$(cd "$TMP_ROOT" && GIT_DIR="$1/.git" GIT_WORK_TREE="$TMP_ROOT/c59-tree" git update-ref refs/heads/master refs/heads/feat/x 2>&1)
    RUN_CODE=$?
  }
  c59_move c59
  judge "c59: with a working awk, a relative GIT_DIR and a work tree elsewhere, the move of master is refused" \
    refused "no remote has"
  GIT_COMMON_DIR=c59/.git c59_move c59
  judge "c59: and refused with a relative GIT_COMMON_DIR" refused "no remote has"
  GIT_OBJECT_DIRECTORY=c59/.git/objects c59_move c59
  judge "c59: and refused with a relative GIT_OBJECT_DIRECTORY" refused "no remote has"
  PATH="$no_awk" c59_move c59
  judge "c59: and refused with an awk that fails" refused "refusing rather than guessing"
  PATH="$no_awk" c59_move c59n
  judge "c59: with an awk that fails, the same move in a repo with no house.json is not refused" ok

  # Cost. pack-refs and gc hand this hook every branch at once and a fetch into a
  # branch every remote-tracking ref, so it must stay linear in its lines.
  #
  # Each shape is measured at a size and at 8 times it, less the cost of a one-line
  # transaction: linear work gives 8, and a quadratic term a tenth of the linear cost
  # already 13. The limit is 12. A ratio of CPU time holds on a slow runner and
  # beside the other parts, and load only ever adds, so each cost is the least of up
  # to 5 samples. The smaller cost is floored at 10 ms against timer granularity.

  # cpu_mark <var> -- sets <var> to the CPU milliseconds (user + system) of every
  # child this shell has waited for.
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
  # rt_cpu_least <dir> <input-file> <var> -- runs the guard once on <input-file> and
  # keeps its CPU milliseconds in <var> when they are the first or the least so far.
  # Returns the hook's exit code.
  rt_cpu_least() {
    local _a=0 _b=0 _rc # set by cpu_mark through printf -v
    cpu_mark _a
    (cd "$1" && HOUSE_GITHOOKS_DIR="$1/.githooks" \
      bash "$1/.githooks/reference-transaction.d/10-house-branch" prepared <"$2" >/dev/null 2>&1)
    _rc=$?
    cpu_mark _b
    [[ -z "${!3}" || $((_b - _a)) -lt "${!3}" ]] && printf -v "$3" '%s' "$((_b - _a))"
    return "$_rc"
  }

  unpublished_repo c48
  seed=$(sha "$r" master)
  # The mixed shape alternates between two manifests, neither of them HEAD's: each
  # must be parsed once, not once per line.
  for side in 1 2; do
    git -C "$r" checkout -q -b "c48-side$side" master
    commit_policy "$r" pr "\"master\", \"main\", \"side$side\""
  done
  git -C "$r" checkout -q feat/x
  awk -v seed="$seed" -v s1="$(sha "$r" c48-side1)" -v s2="$(sha "$r" c48-side2)" -v to="$tip" -v out="$TMP_ROOT/c48" 'BEGIN {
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
  [[ "$t_same" -lt 10 ]] && t_same=10
  [[ "$t_alt" -le $((3 * t_same)) ]]; held=$?
  check "c48: 200 branches alternating between two manifests cost a small multiple of one shared manifest" \
    "a shared manifest took ${t_same} ms CPU and alternating ones took ${t_alt} ms, more than 3x"
fi

# --- 8c. pre-push: the strict default keeps HEAD's protected names (ADR 0027) --
echo "-- pre-push: strict default and protected names --"

# reset_remote <branch> <remote> [seen] -- puts the remote's <branch> back on
# `landed`, which `r` lacks, and `r`'s tracking ref on <seen>, or on nothing. A push
# a broken hook let through moves both, and the next case would then pass.
reset_remote() {
  git -C "$r.git" update-ref "refs/heads/$1" "$landed"
  if [[ -n "${3:-}" ]]; then
    unguarded "$r" update-ref "refs/remotes/$2/$1" "$3"
  else
    unguarded "$r" update-ref -d "refs/remotes/$2/$1"
  fi
}

# With no remote-tracking ref to stand in (a push to a URL, or to a remote never
# fetched), the strict default still protects every name HEAD's house.json does.
new_repo c44
commit_policy "$r" pr '"main", "release"'
unguarded "$r" push -q origin master
remote_work c44-clone release
git -C "$r" checkout -q -b feat/x
commit_file "$r" "src/f.js"
git -C "$r" remote add other "$r.git"
for to in "c44 $r.git" "c45 other"; do
  how="through a URL"; over="to a URL"
  [[ "$to" == c45* ]] && how="through a remote never fetched" && over="to a remote never fetched"
  reset_remote release other
  expect_refused "${to%% *}: a force push $over over a release commit this clone lacks is refused" \
    "is not in this clone" "$r" push --force "${to#* }" feat/x:refs/heads/release
  reset_remote release other
  expect_refused "${to%% *}: deleting release $how is refused" \
    "deleting a protected branch" "$r" push "${to#* }" --delete release
done

# HEAD's names are added where a tracking ref stands in too: origin/rel was last
# seen at a commit whose house.json does not protect rel.
new_repo c51
unguarded "$r" push -q origin master:refs/heads/rel
seen=$(sha "$r" refs/remotes/origin/rel)
remote_work c51-clone rel
git -C "$r" checkout -q -b feat/x
commit_policy "$r" pr '"main", "rel"'
reset_remote rel origin "$seen"
expect_refused "c51: a force push over a commit this clone lacks keeps HEAD's protected names when a tracking ref stands in" \
  "is not in this clone" "$r" push --force origin feat/x:refs/heads/rel
reset_remote rel origin "$seen"
expect_refused "c51: deleting a branch HEAD protects is refused when a tracking ref stands in" \
  "deleting a protected branch" "$r" push origin --delete rel

# A tracking ref whose commit has no house.json says nothing about what the remote
# runs now.
new_repo c52
unguarded "$r" checkout -q -b bare-main
commit_policy "$r" none
unguarded "$r" push -q origin bare-main:refs/heads/main
remote_work c52-clone main
unguarded "$r" checkout -q -f -b feat/d master
commit_policy "$r" direct
expect_refused "c52: a tracking ref with no house.json gets the strict default, not a direct HEAD" \
  "is not in this clone" "$r" push --force origin feat/d:refs/heads/main

# The stand-in is read by its exact full name. HEAD commits `direct` and protects
# only master, so nothing but the strict default protects main.
new_repo c53
remote_work c53-clone main
unguarded "$r" checkout -q -b feat/d master
commit_policy "$r" direct '"master"'
unguarded "$r" branch "refs/remotes/origin/main" feat/d
expect_refused "c53: a local branch named like a tracking ref does not stand in for one" \
  "is not in this clone" "$r" push --force origin feat/d:refs/heads/main
git -C "$r.git" update-ref refs/heads/main "$landed"
expect_refused "c53: a push to a URL with a colon has no stand-in, so the strict default decides" \
  "is not in this clone" "$r" push --force "file://$r.git" feat/d:refs/heads/main

# And only for a configured remote: `up` is a path to a repo, and the leftover
# refs/remotes/up/main says `direct`.
new_repo c54
git init -q --bare "$r/up"
remote_work c54-clone main src/main.js "$r/up"
unguarded "$r" checkout -q -b feat/d master
commit_policy "$r" direct '"master"'
unguarded "$r" update-ref refs/remotes/up/main feat/d
expect_refused "c54: a leftover tracking ref for a name that is not a configured remote does not stand in" \
  "is not in this clone" "$r" push --force up feat/d:refs/heads/main

# One push of many branches starts no more git processes than a push of one (#904),
# counted by a `git` on PATH. Each line's remote commit differs.
feature_repo c61
stub "$TMP_ROOT/c61-bin" git "echo x >>'$TMP_ROOT/c61.log'; exec '$(command -v git)' \"\$@\""
# c61_push <lines>: sets RUN_CODE, RUN_OUT and c61_calls.
c61_push() {
  : >"$TMP_ROOT/c61.log"
  PATH="$TMP_ROOT/c61-bin:$PATH" feed "$r" pre-push.d/10-house-branch "$1" origin "$r.git"
  c61_calls=$(grep -c x "$TMP_ROOT/c61.log")
}
c61_shas=()
for i in 1 2 3 4 5 6 7 8; do
  git -C "$r" commit -q --allow-empty -m "c61 $i"
  c61_shas[i]=$(sha "$r")
done
for kind in creating updating; do
  lines=""
  for i in 1 2 3 4 5 6 7 8; do
    old=$zero
    [[ "$kind" == updating ]] && old=${c61_shas[i]}
    lines+="${lines:+$'\n'}refs/heads/feat/x ${c61_shas[8]} refs/heads/b$i $old"
  done
  c61_push "${lines%%$'\n'*}"
  one_code=$RUN_CODE one_calls=$c61_calls
  c61_push "$lines"
  [[ "$one_code" -eq 0 && "$RUN_CODE" -eq 0 && "$one_calls" -gt 0 && "$c61_calls" -eq "$one_calls" ]]; held=$?
  check "c61: $kind 8 branches starts as many git processes as $kind 1" \
    "1 line took $one_calls git calls (exit $one_code), 8 took $c61_calls (exit $RUN_CODE): $RUN_OUT"
done

# One push, many answers. rel's remote commit says pr and protects rel; x1's says
# direct; held's is one this clone lacks; gone is deleted; new1 and a tag are created.
new_repo c62
for b in "rel pr" "x1 direct"; do
  git -C "$r" checkout -q -b "${b% *}" master
  commit_policy "$r" "${b#* }" '"main", "rel", "x1"'
done
unguarded "$r" push -q origin rel x1 master:held master:gone
remote_work c62-clone held
git -C "$r" checkout -q -b feat/x master
commit_policy "$r" pr '"main", "held", "gone"'
git -C "$r" tag v1
run_git "$r" push --force origin refs/tags/v1 :gone feat/x:refs/heads/new1 \
  feat/x:refs/heads/x1 feat/x:refs/heads/held feat/x:refs/heads/rel feat/x:refs/heads/master
named=$(refused_refs | tr ' ' '\n' | sort | tr '\n' ' ')
[[ "$RUN_CODE" -ne 0 && "$named" == "gone held master rel " ]]; held=$?
check "c62: a push of many refs decides each branch by its own remote commit" \
  "the refusals named: $named -- $RUN_OUT"

fi
if part_on 3; then
# --- 9. the policy is read from HEAD, not from the working tree --------------
echo "-- policy source --"

new_repo c24
write_manifest "$r" direct
stage "$r" "src/a.js"
expect_refused "an uncommitted branchPolicy: direct does not weaken the floor" \
  "needs a PR" "$r" commit -m "sneaky"

# The mirror: HEAD is the source, not the stricter of the two.
new_repo c25 direct
write_manifest "$r" pr
stage "$r" "src/a.js"
expect_ok "an uncommitted branchPolicy: pr does not arm a direct-policy repo" \
  "$r" commit -m "direct policy stands"

new_repo c26
commit_policy "$r" direct
expect_refused "a pushed commit cannot carry its own weaker policy" \
  "needs a PR" "$r" push origin master

# A replace ref rewrites what `HEAD:house.json` reads as, and moves no ref.
new_repo c31
git -C "$r" checkout -q -b side
commit_policy "$r" direct
git -C "$r" checkout -q -f master
git -C "$r" replace -f master side
stage "$r" "src/a.js"
expect_refused "a replace ref does not change the policy the floor reads" \
  "house pre-commit" "$r" commit -m "replaced"

r="$TMP_ROOT/c27"; init_repo "$r"
write_manifest "$r" pr
install_floor "$r"
arm "$r"
stage "$r" "src/a.js"
expect_refused "before the first commit the working-tree house.json is read" \
  "needs a PR" "$r" commit -m "initial"

# --- 9b. the policy comes from the ref it governs (ADR 0027) -----------------
echo "-- policy from the governed ref --"

if [[ "$RT_SUPPORTED" -eq 1 ]]; then
  feature_repo c33
  commit_policy "$r" direct
  expect_refused "c33: a direct policy committed on HEAD does not let master move to an unpublished commit" \
    "no remote has" "$r" update-ref refs/heads/master HEAD
  feature_repo c34
  commit_policy "$r" none
  expect_refused "c34: a HEAD with no house.json does not let master move to an unpublished commit" \
    "no remote has" "$r" update-ref refs/heads/master HEAD
else
  skip "c33 and c34: HEAD's policy does not let master move to an unpublished commit" "$RT_WHY"
fi

# When the remote's commit is not in this clone, its stand-in is this clone's last
# sight of it, and with none the strict default; never HEAD.
feature_repo c35
commit_policy "$r" direct
remote_work c35-clone
expect_refused "c35: a remote commit this clone lacks is judged by origin/master's policy, not HEAD's" \
  "is not in this clone" "$r" push --force origin feat/x:master

feature_repo c36
commit_policy "$r" direct
remote_work c36-clone
unguarded "$r" update-ref -d refs/remotes/origin/master
expect_refused "c36: with no remote-tracking ref either, the strict default refuses" \
  "is not in this clone" "$r" push --force origin feat/x:master

# The positive control: `direct` is on origin/master as this clone last saw it.
new_repo c37
commit_policy "$r" direct
unguarded "$r" push -q origin master
git -C "$r" checkout -q -b feat/x
commit_file "$r" "src/f.js"
remote_work c37-clone
expect_ok "c37: origin/master's merged direct policy governs a push over a commit this clone lacks" \
  "$r" push -q --force origin feat/x:master

# --- 9c. the ordinary clones stay green ---------------------------------------
echo "-- shallow and offline clones --"

new_repo c40
remote_work c40-clone
shallow="$TMP_ROOT/c40-shallow"
clone_of "$r" "$shallow" --depth 1
arm "$shallow"
stage "$shallow" "src/a.js"
expect_refused "c40: a shallow clone refuses a commit on master" "needs a PR" \
  "$shallow" commit -m "on master"
git -C "$shallow" checkout -q -b feat/x
expect_ok "c40: a shallow clone commits on a feature branch" "$shallow" commit -m "feature"
expect_ok "c40: a shallow clone pushes a feature branch" "$shallow" push -q origin feat/x
git -C "$shallow" checkout -q master
remote_work c40-clone2 master "src/again.js"
run_git "$shallow" pull -q --ff-only
[[ "$RUN_CODE" -eq 0 && -f "$shallow/src/again.js" ]]; held=$?
check "c40: a shallow clone fast-forwards master from the remote" "exit $RUN_CODE: $RUN_OUT"

# No hook fetches: every answer comes from the refs this clone already has.
master_ahead c41
git -C "$r" remote set-url origin "$TMP_ROOT/c41-gone.git"
expect_ok "c41: offline, master resets to origin/master" "$r" reset -q --hard origin/master
stage "$r" "src/a.js"
expect_refused "c41: offline, a commit on master is still refused" "needs a PR" \
  "$r" commit -m "on master"
git -C "$r" checkout -q -b feat/x
expect_ok "c41: offline, a commit on a feature branch passes" "$r" commit -m "feature"

# --- 9d. the floor is armed under any policy (ADR 0027) -----------------------
echo "-- arming under branchPolicy direct --"

# The dispatchers also run the secrets scaffold, so a direct repo needs them too.
new_repo c42 direct
disarm "$r"
cp "$SECRETS_SCAFFOLD" "$r/.githooks/pre-commit.d/20-secrets"
chmod +x "$r/.githooks/pre-commit.d/20-secrets"
git -C "$r" add .githooks
git -C "$r" commit -q -m "the secrets scaffold"
bash "$ARM" --repo "$r" >/dev/null 2>&1
expect_armed "c42: branchPolicy direct: the arming script arms the floor" "$r"
stage "$r" ".env" "TOKEN=not-a-real-one"
expect_refused "c42: branchPolicy direct: 20-secrets refuses a staged .env" \
  "secrets or sensitive data" "$r" commit -m "a secret"
git -C "$r" rm -q -f --cached .env
rm -f "$r/.env"
stage "$r" "src/a.js"
expect_ok "c42: branchPolicy direct: a commit on master still passes" "$r" commit -m "direct"

# Whether to arm is read from the committed house.json, as the hooks read it.
new_repo c43
fresh="$TMP_ROOT/c43-fresh"
clone_of "$r" "$fresh"
write_manifest "$fresh" direct
bash "$ARM" --repo "$fresh" >/dev/null 2>&1
expect_armed "c43: an uncommitted direct in a fresh clone does not stop arming" "$fresh"
stage "$fresh" "src/a.js"
expect_refused "c43: the committed pr policy still refuses a commit on master" "needs a PR" \
  "$fresh" commit -m "on master"

# So is which child of the session's folder counts as a house repo.
new_repo c47-parent/child
disarm "$r"
rm -f "$r/house.json"
expect_child_armed "c47: a child repo whose house.json is committed but deleted from the working tree is armed" \
  "$TMP_ROOT/c47-parent" "$r"

# An offline partial clone whose HEAD house.json was never fetched: arming must
# neither read the working tree in its place nor read the repo as not adopted (#904).
new_adopted_repo "$TMP_ROOT/c60n" none
new_repo c60
parent="$TMP_ROOT/c60-parent"
mkdir -p "$parent"
clone_of "$TMP_ROOT/c60n" "$TMP_ROOT/c60-none" --no-checkout --filter=blob:none
clone_of "$TMP_ROOT/c60n" "$TMP_ROOT/c60-none-treeless" --no-checkout --filter=tree:0
clone_of "$r" "$parent/blobless" --no-checkout --filter=blob:none
clone_of "$r" "$TMP_ROOT/c60-off" --no-checkout --filter=blob:none
clone_of "$r" "$TMP_ROOT/c60-treeless" --no-checkout --filter=tree:0
for c in "$parent/blobless" "$TMP_ROOT/c60-off" "$TMP_ROOT/c60-treeless" "$TMP_ROOT/c60-none"; do
  install_floor "$c"
done
printf '{"modules": {"github": {"enabled": false}}}\n' >"$TMP_ROOT/c60-off/house.json"
mv "$r.git" "$TMP_ROOT/c60-gone.git"
mv "$TMP_ROOT/c60n.git" "$TMP_ROOT/c60n-gone.git"
for c in "$parent/blobless" "$TMP_ROOT/c60-off" "$TMP_ROOT/c60-treeless"; do
  if git -C "$c" cat-file -e HEAD:house.json 2>/dev/null; then
    fail "c60: fixture" "HEAD:house.json is readable offline in $c, so nothing below tests an unread policy"
  fi
done
for c in "off:a working tree that turns the github module off" "treeless:a treeless clone"; do
  bash "$ARM" --repo "$TMP_ROOT/c60-${c%%:*}" >/dev/null 2>&1
  expect_armed "c60: an unread HEAD house.json still arms, with ${c#*:}" "$TMP_ROOT/c60-${c%%:*}"
done
disarm "$TMP_ROOT/c60-treeless"
GIT_NO_LAZY_FETCH=1 bash "$ARM" --repo "$TMP_ROOT/c60-treeless" >/dev/null 2>&1
expect_armed "c60: and a treeless clone with git's lazy fetching off (#916)" "$TMP_ROOT/c60-treeless"
bash "$ARM" --repo "$TMP_ROOT/c60-none" >/dev/null 2>&1
run_git "$TMP_ROOT/c60-none" config --get core.hooksPath
[[ -z "$RUN_OUT" ]]; held=$?
check "c60: a partial clone whose HEAD has no house.json is not armed" "core.hooksPath is [$RUN_OUT]"
RUN_OUT=$(bash "$ARM" --repo "$TMP_ROOT/c60-none-treeless" 2>&1)
[[ -z "$RUN_OUT" ]]; held=$?
check "c60: an unread HEAD with no floor checked out is silent" "it printed: $RUN_OUT"
expect_child_armed "c60: a child repo with an unread HEAD house.json is armed" "$parent" "$parent/blobless"

# A treeless clone that never checked HEAD out has, offline, no tree that could name
# house.json: whether there is one is unread, not no (#904). The dispatcher is run
# directly, since `git commit` needs the tree too.
new_adopted_repo "$TMP_ROOT/c63n" none
new_repo c63
clone_of "$r" "$TMP_ROOT/c63-treeless" --no-checkout --filter=tree:0
clone_of "$TMP_ROOT/c63n" "$TMP_ROOT/c63-none-blobless" --no-checkout --filter=blob:none
clone_of "$TMP_ROOT/c63n" "$TMP_ROOT/c63-none-treeless" --filter=tree:0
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
feed "$TMP_ROOT/c63-treeless" pre-commit ""
judge "c63: offline, a HEAD whose tree was never fetched refuses the commit rather than read as not adopted" \
  refused "cannot be read"
# git then answers for an unfetched tree as for one with no such path (#913).
GIT_NO_LAZY_FETCH=1 feed "$TMP_ROOT/c63-treeless" pre-commit ""
judge "c63: with lazy fetching off, a HEAD whose tree was never fetched refuses the commit too" \
  refused "cannot be read"
for c in "none-blobless:a blobless clone with no house.json" "none-treeless:a treeless clone with no house.json" \
  "unborn:a repo with no commit and no house.json" "unborn-direct:a repo with no commit and a direct house.json"; do
  feed "$TMP_ROOT/c63-${c%%:*}" pre-commit ""
  judge "c63: ${c#*:} is not refused" ok
done

# Without the list of branches every line reads as a creation, which is allowed, so
# a `for-each-ref` that fails must refuse (#904). git puts its own folder first on a
# hook's PATH, so the dispatcher is run directly.
new_adopted_repo "$TMP_ROOT/c64n" none
unpublished_repo c64
init_repo "$TMP_ROOT/c64-unborn"
write_manifest "$TMP_ROOT/c64-unborn" pr
install_floor "$TMP_ROOT/c64-unborn"
stub "$TMP_ROOT/c64-bin" git "for a in \"\$@\"; do [ \"\$a\" = for-each-ref ] && exit 128; done; exec '$(command -v git)' \"\$@\""
# c64_txn <dir>: hands <dir>'s hook a move of master.
c64_txn() {
  PATH="$TMP_ROOT/c64-bin:$PATH" feed "$1" reference-transaction \
    "0000000000000000000000000000000000000000 $tip refs/heads/master" prepared
}
c64_txn "$r"
judge "c64: with a for-each-ref that fails, a move of master is refused" refused "refusing rather than guessing"
unguarded "$r" checkout -q -b bare
commit_policy "$r" none
c64_txn "$r"
judge "c64: and refused from a HEAD with no house.json, since master has one" refused "refusing rather than guessing"
c64_txn "$TMP_ROOT/c64n"
judge "c64: a repo with no house.json is not refused" ok
c64_txn "$TMP_ROOT/c64-unborn"
judge "c64: a repo with no commit yet is not refused" ok
expect_ok "c64: in a healthy repo, creating a branch is not refused" "$r" branch new-branch feat/x

# --- 11. worktrees share the hooks path --------------------------------------
echo "-- worktrees --"

feature_repo c20
git -C "$r" worktree add -q "$TMP_ROOT/c20-wt" master 2>/dev/null
stage "$TMP_ROOT/c20-wt" "src/w.js"
expect_refused "a commit on master from a linked worktree is refused" "needs a PR" \
  "$TMP_ROOT/c20-wt" commit -m "from a worktree"

# #68: git exports GIT_DIR and GIT_INDEX_FILE into a hook run from a linked worktree,
# which made every tracked .d hook but the guard read as untracked there.
feature_repo c20d
put_hook "$r/.githooks/pre-commit.d/20-probe" "$r/probe.marker"
git -C "$r" add .githooks
unguarded "$r" commit -m "probe hook"
git -C "$r" worktree add -q "$TMP_ROOT/c20d-wt" -b feat/probe master 2>/dev/null
stage "$TMP_ROOT/c20d-wt" "src/w2.js"
run_git "$TMP_ROOT/c20d-wt" commit -m "trip the probe"
[[ "$RUN_CODE" -eq 0 && -f "$r/probe.marker" && "$RUN_OUT" != *"not tracked"* ]]; held=$?
check "issue #68: a tracked .d hook runs from a commit made in a linked worktree" "exit $RUN_CODE: $RUN_OUT"

feature_repo c20e
put_hook "$r/.githooks/pre-commit.d/25-untracked" "$r/untracked.marker"
git -C "$r" worktree add -q "$TMP_ROOT/c20e-wt" -b feat/untracked master 2>/dev/null
stage "$TMP_ROOT/c20e-wt" "src/w3.js"
run_git "$TMP_ROOT/c20e-wt" commit -m "should refuse the untracked hook"
[[ "$RUN_CODE" -ne 0 && ! -f "$r/untracked.marker" && "$RUN_OUT" == *"25-untracked"* && "$RUN_OUT" == *"not tracked"* ]]; held=$?
check "issue #68: an untracked .d hook still refuses from a linked worktree" "exit $RUN_CODE: $RUN_OUT"

# --- 12. the seam the floor cannot see ----------------------------------------
echo "-- documented seams --"

# git runs pre-push from `git push` only, so the guard's header has to say where a
# send-pack is stopped.
grep -q 'send-pack' "$SRC/pre-push.d/10-house-branch"; held=$?
check "the pre-push guard's header names the send-pack seam" \
  "no mention of send-pack in $SRC/pre-push.d/10-house-branch"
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
