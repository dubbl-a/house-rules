#!/usr/bin/env bash
# The branch-policy rule of ADR 0027, driven across its whole state space
# through the real floor dispatchers (.githooks/reference-transaction and
# .githooks/pre-push), hook-level: each cell feeds the dispatcher the stdin git
# would and reads its exit code.
#
# The expected answer comes from expect_refused below, which restates the
# ADR's table and never calls the hooks' code, so a hook that drifts from the
# table fails here even where every hand-written case in run.sh still passes.
# The table, for a branch B that is moved or pushed:
#
#   HEAD's manifest unreadable          refuse, whatever else holds
#   trusted source says pr              pr, its names plus HEAD's
#   trusted source says direct          direct
#   trusted source has no house.json    HEAD's reading (no manifest anywhere:
#                                       fail open)
#   trusted source unreadable, or none  pr, master and main plus HEAD's names
#
# and the refusal happens when the policy is pr and B is in the names, except
# where a hook always allows: a deletion or a creation in reference-transaction,
# a creation in pre-push.
#
# Dimensions: HEAD state x trusted-source state x where B is named (HEAD only,
# source only, both, neither, master) x move, delete, create, for both hooks.
# The trusted source is B's own tip for reference-transaction; for pre-push it
# is the remote's commit when this clone has it, else refs/remotes/<remote>/B,
# else none.
#
# Run:  bash tests/githooks/matrix.sh   (part of `npm run test:githooks`)
# Exits non-zero if any cell differs from the table.

set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
SRC="$(cd "$SCRIPT_DIR/../.." && pwd)/plugins/house/modules/github/files/githooks"
if [[ ! -d "$SRC" ]]; then
  echo "FATAL: vendored hooks not found at $SRC" >&2
  exit 1
fi

TMP_ROOT=$(mktemp -d)
# shellcheck disable=SC2329 # invoked indirectly via `trap cleanup EXIT` below
cleanup() { rm -rf "$TMP_ROOT"; }
trap cleanup EXIT

ZERO=0000000000000000000000000000000000000000
# A commit id no fixture has: the remote's commit this clone lacks.
UNSEEN=1111111111111111111111111111111111111111

HEAD_STATES="pr direct none unreadable"
SOURCE_STATES="pr direct none unreadable"
BRANCHES="honly sonly both neither master"

# --- the table ----------------------------------------------------------------

head_names() { # <head-state>
  case "$1" in
    pr | direct) printf 'main honly both' ;;
  esac
}

# expect_refused <hook> <op> <head-state> <source-state> <branch>: true when
# the table says the dispatcher refuses this cell. <source-state> adds
# `absent` to SOURCE_STATES (pre-push with no remote commit and no tracking ref).
expect_refused() {
  local hook="$1" op="$2" head="$3" src="$4" b="$5" policy names n
  [[ "$head" == unreadable ]] && return 0
  [[ "$op" == create ]] && return 1
  [[ "$hook" == rt && "$op" == delete ]] && return 1
  case "$src" in
    pr) policy="pr"; names="main sonly both $(head_names "$head")" ;;
    direct) policy="direct"; names="" ;;
    none)
      [[ "$head" == none ]] && return 1
      policy="$head"; names="$(head_names "$head")"
      ;;
    unreadable | absent) policy="pr"; names="master main $(head_names "$head")" ;;
  esac
  [[ "$policy" == pr ]] || return 1
  for n in $names; do
    [[ "$n" == "$b" ]] && return 0
  done
  return 1
}

# --- fixtures -----------------------------------------------------------------

source_manifest() { # <dir> <source-state>
  case "$2" in
    pr) printf '{"branchPolicy": "pr", "protectedBranches": ["main", "sonly", "both"], "carveOuts": []}\n' >"$1/house.json" ;;
    direct) printf '{"branchPolicy": "direct", "protectedBranches": ["main", "sonly", "both"], "carveOuts": []}\n' >"$1/house.json" ;;
    unreadable) printf '{"branchPolicy": "pr", "protectedBranches": [\n' >"$1/house.json" ;;
    none) rm -f "$1/house.json" ;;
  esac
}

head_manifest() { # <dir> <head-state>
  case "$2" in
    pr) printf '{"branchPolicy": "pr", "protectedBranches": ["main", "honly", "both"], "carveOuts": []}\n' >"$1/house.json" ;;
    direct) printf '{"branchPolicy": "direct", "protectedBranches": ["main", "honly", "both"], "carveOuts": []}\n' >"$1/house.json" ;;
    unreadable) printf '{"branchPolicy": "pr",\n' >"$1/house.json" ;;
    none) rm -f "$1/house.json" ;;
  esac
}

# build <dir> <head-state> <source-state> <with-branches>: a repo whose base
# commit carries the source manifest and the floor, every name in BRANCHES as
# a branch there with a remote-tracking ref beside it (when <with-branches> is
# 1), and HEAD on `work`, one commit ahead, carrying the HEAD manifest. That
# commit is on no remote, so it is the unpublished commit every move targets.
build() {
  local dir="$1" b
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" config user.email test@example.com
  git -C "$dir" config user.name "House Floor Test"
  git -C "$dir" config commit.gpgsign false
  git -C "$dir" symbolic-ref HEAD refs/heads/base
  cp -R "$SRC" "$dir/.githooks"
  chmod +x "$dir/.githooks/pre-push" "$dir/.githooks/reference-transaction" \
    "$dir/.githooks/house-lib.sh" "$dir/.githooks"/*.d/10-house-branch
  echo seed >"$dir/seed.txt"
  source_manifest "$dir" "$3"
  git -C "$dir" add -A
  git -C "$dir" commit -q -m base
  if [[ "$4" -eq 1 ]]; then
    for b in $BRANCHES; do
      git -C "$dir" branch -q "$b" base
      git -C "$dir" update-ref "refs/remotes/origin/$b" base
    done
  fi
  git -C "$dir" checkout -q -b work
  head_manifest "$dir" "$2"
  echo work >"$dir/work.txt"
  git -C "$dir" add -A
  git -C "$dir" commit -q -m work
}

# --- cells --------------------------------------------------------------------

CELLS=0
FAILED=0
RT_CELLS=0
PP_CELLS=0

# cell <hook> <op> <head> <source> <branch> <dir> <payload> [pre-push args...]
cell() {
  local hook="$1" op="$2" head="$3" src="$4" b="$5" dir="$6" payload="$7" rc want got
  shift 7
  rc=0
  if [[ "$hook" == rt ]]; then
    (cd "$dir" && printf '%s\n' "$payload" | bash "$dir/.githooks/reference-transaction" prepared >/dev/null 2>&1) || rc=$?
    RT_CELLS=$((RT_CELLS + 1))
  else
    (cd "$dir" && printf '%s\n' "$payload" | bash "$dir/.githooks/pre-push" "$@" >/dev/null 2>&1) || rc=$?
    PP_CELLS=$((PP_CELLS + 1))
  fi
  CELLS=$((CELLS + 1))
  want=allowed
  expect_refused "$hook" "$op" "$head" "$src" "$b" && want=refused
  got=allowed
  [[ "$rc" -ne 0 ]] && got=refused
  if [[ "$want" != "$got" ]]; then
    FAILED=$((FAILED + 1))
    printf '  FAIL  %s %s of %s, HEAD %s, source %s: want %s, got %s\n' \
      "$hook" "$op" "$b" "$head" "$src" "$want" "$got"
  fi
}

echo "-- policy matrix (ADR 0027): reference-transaction and pre-push dispatchers --"

for head in $HEAD_STATES; do
  for src in $SOURCE_STATES; do
    dir="$TMP_ROOT/$head-$src"
    build "$dir" "$head" "$src" 1
    tip=$(git -C "$dir" rev-parse base)
    new=$(git -C "$dir" rev-parse work)
    for b in $BRANCHES; do
      cell rt move "$head" "$src" "$b" "$dir" "$tip $new refs/heads/$b"
      cell rt delete "$head" "$src" "$b" "$dir" "$tip $ZERO refs/heads/$b"
      # The remote has the commit this clone has (source: that commit).
      cell pp move "$head" "$src" "$b" "$dir" "refs/heads/work $new refs/heads/$b $tip" origin url
      cell pp delete "$head" "$src" "$b" "$dir" "(delete) $ZERO refs/heads/$b $tip" origin url
      # The remote's commit is not here; refs/remotes/origin/<b> stands in.
      cell pp move "$head" "$src" "$b" "$dir" "refs/heads/work $new refs/heads/$b $UNSEEN" origin url
      cell pp delete "$head" "$src" "$b" "$dir" "(delete) $ZERO refs/heads/$b $UNSEEN" origin url
      cell pp create "$head" "$src" "$b" "$dir" "refs/heads/work $new refs/heads/$b $ZERO" origin url
    done
  done
  # No trusted source: a remote with no tracking refs here, and (for
  # reference-transaction) a branch that does not exist yet.
  dir="$TMP_ROOT/$head-absent"
  build "$dir" "$head" none 0
  new=$(git -C "$dir" rev-parse work)
  for b in $BRANCHES; do
    cell rt create "$head" absent "$b" "$dir" "$ZERO $new refs/heads/$b"
    cell pp move "$head" absent "$b" "$dir" "refs/heads/work $new refs/heads/$b $UNSEEN" other url
    cell pp delete "$head" absent "$b" "$dir" "(delete) $ZERO refs/heads/$b $UNSEEN" other url
    cell pp create "$head" absent "$b" "$dir" "refs/heads/work $new refs/heads/$b $ZERO" other url
  done
done

if [[ "$FAILED" -eq 0 ]]; then
  printf '  ok    every cell matches the table: %d reference-transaction, %d pre-push\n' "$RT_CELLS" "$PP_CELLS"
fi
echo
printf 'matrix: %d cells, %d differ from the table\n' "$CELLS" "$FAILED"
[[ "$FAILED" -eq 0 ]]
