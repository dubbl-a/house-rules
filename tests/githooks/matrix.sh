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
#   trusted source says pr              pr, its names plus HEAD's, its
#                                       carve-outs
#   trusted source says direct          direct
#   trusted source has no house.json    HEAD's reading, carve-outs included (no
#                                       manifest anywhere: fail open); but a
#                                       remote-tracking ref standing in for the
#                                       remote's commit gets the next row
#   trusted source unreadable, or none  pr, master and main plus HEAD's names,
#                                       no carve-outs
#
# and the refusal happens when the policy is pr and B is in the names, unless
# the change is confined to the carve-outs and the hook can see it (both
# commits in this clone), or the hook always allows: a deletion or a creation
# in reference-transaction, a creation in pre-push.
#
# Dimensions: HEAD state x trusted-source state (each with and without
# carve-outs where it has a policy) x where B is named (HEAD only, source only,
# both, neither, master) x move, docs-only move, delete, create, for both
# hooks. The trusted source is B's own tip for reference-transaction; for
# pre-push it is the remote's commit when this clone has it, else
# refs/remotes/<remote>/B for a configured remote, else none. In the
# remote-commit cells the tracking ref for the remote says the opposite of the
# remote's commit, so a hook that reads the stand-in where it has the real
# commit fails.
#
# Run:  bash tests/githooks/matrix.sh   (part of `npm run test:githooks`)
# The HEAD states run side by side, one process each, output in order.
# Exits non-zero if any cell differs from the table.

set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
SRC="$(cd "$SCRIPT_DIR/../.." && pwd)/plugins/house/modules/github/files/githooks"
. "$SCRIPT_DIR/../git-quiet.sh" || exit 1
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

HEAD_STATES="pr pr+co direct none unreadable"
SOURCE_STATES="pr pr+co direct none unreadable"
BRANCHES="honly sonly both neither master"

# --- the table ----------------------------------------------------------------

policy_of() { printf '%s' "${1%+co}"; }
has_co() { [[ "$1" == *+co ]]; }
head_names() { # <head-state>
  case "$(policy_of "$1")" in
    pr | direct) printf 'main honly both' ;;
  esac
}

# expect_refused <hook> <op> <path> <head-state> <source-state> <branch>: true
# when the table says the dispatcher refuses this cell. <path> is `rt`, or for
# pre-push `remote` (the remote's commit is here), `tracking` (a configured
# remote's tracking ref stands in) or `absent` (neither).
expect_refused() {
  local hook="$1" op="$2" path="$3" head="$4" src="$5" b="$6" policy names co=no n
  [[ "$head" == unreadable ]] && return 0
  [[ "$op" == create ]] && return 1
  [[ "$hook" == rt && "$op" == delete ]] && return 1
  [[ "$path" == tracking && "$src" == none ]] && src=absent
  case "$src" in
    pr* | direct*)
      policy=$(policy_of "$src"); names="main sonly both $(head_names "$head")"
      has_co "$src" && co=yes
      ;;
    none)
      [[ "$head" == none ]] && return 1
      policy=$(policy_of "$head"); names="$(head_names "$head")"
      has_co "$head" && co=yes
      ;;
    unreadable | absent) policy="pr"; names="master main $(head_names "$head")" ;;
  esac
  [[ "$policy" == pr ]] || return 1
  for n in $names; do
    if [[ "$n" == "$b" ]]; then
      # A docs-only change passes under a docs/* carve-out, where the hook
      # has both commits to diff: reference-transaction, and pre-push when the
      # remote's commit is here.
      [[ "$op" == docs && "$co" == yes && ( "$path" == rt || "$path" == remote ) ]] && return 1
      return 0
    fi
  done
  return 1
}

# --- fixtures -----------------------------------------------------------------

# manifest <dir> <state> <names-json>
manifest() {
  local co="[]"
  has_co "$2" && co='["docs/*"]'
  case "$2" in
    pr* | direct*) printf '{"branchPolicy": "%s", "protectedBranches": %s, "carveOuts": %s}\n' "$(policy_of "$2")" "$3" "$co" >"$1/house.json" ;;
    unreadable) printf '{"branchPolicy": "pr", "protectedBranches": %s\n' "$3" >"$1/house.json" ;;
    none) rm -f "$1/house.json" ;;
  esac
}

# The manifest the decoy tracking ref carries: the opposite answer to the
# remote's commit, for every branch name.
opposite_of() {
  case "$1" in
    pr* | unreadable) printf 'direct' ;;
    *) printf 'pr' ;;
  esac
}

# build <dir> <head-state> <source-state> <with-branches>: a repo whose base
# commit carries the source manifest and the floor; when <with-branches> is 1,
# every name in BRANCHES as a branch there, refs/remotes/origin/<b> beside it,
# and refs/remotes/decoy/<b> at a commit carrying the opposite manifest; a
# docs-only child of base; and HEAD on `work`, one commit ahead of base,
# carrying the HEAD manifest. Neither child is on a remote.
build() {
  local dir="$1" b decoy
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" config user.email test@example.com
  git -C "$dir" config user.name "House Floor Test"
  git -C "$dir" config commit.gpgsign false
  git -C "$dir" remote add origin "$dir/no-such-origin.git"
  git -C "$dir" remote add decoy "$dir/no-such-decoy.git"
  git -C "$dir" symbolic-ref HEAD refs/heads/base
  cp -R "$SRC" "$dir/.githooks"
  chmod +x "$dir/.githooks/pre-push" "$dir/.githooks/reference-transaction" \
    "$dir/.githooks/house-lib.sh" "$dir/.githooks"/*.d/10-house-branch
  echo seed >"$dir/seed.txt"
  manifest "$dir" "$3" '["main", "sonly", "both"]'
  git -C "$dir" add -A
  git -C "$dir" commit -q -m base
  if [[ "$4" -eq 1 ]]; then
    git -C "$dir" checkout -q -b decoy-src
    manifest "$dir" "$(opposite_of "$3")" '["master", "main", "honly", "sonly", "both", "neither"]'
    git -C "$dir" add -A
    git -C "$dir" commit -q -m decoy
    decoy=$(git -C "$dir" rev-parse HEAD)
    git -C "$dir" checkout -q base
    git -C "$dir" branch -q -D decoy-src
    for b in $BRANCHES; do
      git -C "$dir" branch -q "$b" base
      git -C "$dir" update-ref "refs/remotes/origin/$b" base
      git -C "$dir" update-ref "refs/remotes/decoy/$b" "$decoy"
    done
  fi
  git -C "$dir" checkout -q -b docs-change
  mkdir -p "$dir/docs"
  echo doc >"$dir/docs/x.md"
  git -C "$dir" add -A
  git -C "$dir" commit -q -m docs
  git -C "$dir" checkout -q -b work base
  manifest "$dir" "$2" '["main", "honly", "both"]'
  echo work >"$dir/work.txt"
  git -C "$dir" add -A
  git -C "$dir" commit -q -m work
}

# --- cells --------------------------------------------------------------------

CELLS=0
FAILED=0

# cell <hook> <op> <path> <head> <source> <branch> <dir> <payload> [pre-push args...]
cell() {
  local hook="$1" op="$2" path="$3" head="$4" src="$5" b="$6" dir="$7" payload="$8" rc want got
  shift 8
  rc=0
  if [[ "$hook" == rt ]]; then
    (cd "$dir" && printf '%s\n' "$payload" | bash "$dir/.githooks/reference-transaction" prepared >/dev/null 2>&1) || rc=$?
  else
    (cd "$dir" && printf '%s\n' "$payload" | bash "$dir/.githooks/pre-push" "$@" >/dev/null 2>&1) || rc=$?
  fi
  CELLS=$((CELLS + 1))
  want=allowed
  expect_refused "$hook" "$op" "$path" "$head" "$src" "$b" && want=refused
  got=allowed
  [[ "$rc" -ne 0 ]] && got=refused
  if [[ "$want" != "$got" ]]; then
    FAILED=$((FAILED + 1))
    printf '  FAIL  %s %s (%s path) of %s, HEAD %s, source %s: want %s, got %s\n' \
      "$hook" "$op" "$path" "$b" "$head" "$src" "$want" "$got"
  fi
}

# run_head <head-state>: every cell for one HEAD state; prints its failures
# and, last, "@@CELLS <cells> <failed>".
run_head() {
  local head="$1" src dir tip new docs b
  for src in $SOURCE_STATES; do
    dir="$TMP_ROOT/$head-$src"
    build "$dir" "$head" "$src" 1
    tip=$(git -C "$dir" rev-parse base)
    new=$(git -C "$dir" rev-parse work)
    docs=$(git -C "$dir" rev-parse docs-change)
    for b in $BRANCHES; do
      cell rt move rt "$head" "$src" "$b" "$dir" "$tip $new refs/heads/$b"
      cell rt docs rt "$head" "$src" "$b" "$dir" "$tip $docs refs/heads/$b"
      cell rt delete rt "$head" "$src" "$b" "$dir" "$tip $ZERO refs/heads/$b"
      # The remote has the commit this clone has; the decoy's tracking ref
      # says the opposite.
      cell pp move remote "$head" "$src" "$b" "$dir" "refs/heads/work $new refs/heads/$b $tip" decoy url
      cell pp docs remote "$head" "$src" "$b" "$dir" "refs/heads/docs-change $docs refs/heads/$b $tip" decoy url
      cell pp delete remote "$head" "$src" "$b" "$dir" "(delete) $ZERO refs/heads/$b $tip" decoy url
      # The remote's commit is not here; refs/remotes/origin/<b> stands in.
      cell pp move tracking "$head" "$src" "$b" "$dir" "refs/heads/work $new refs/heads/$b $UNSEEN" origin url
      cell pp docs tracking "$head" "$src" "$b" "$dir" "refs/heads/docs-change $docs refs/heads/$b $UNSEEN" origin url
      cell pp delete tracking "$head" "$src" "$b" "$dir" "(delete) $ZERO refs/heads/$b $UNSEEN" origin url
      cell pp create tracking "$head" "$src" "$b" "$dir" "refs/heads/work $new refs/heads/$b $ZERO" origin url
    done
  done
  # No trusted source: an unconfigured remote (a URL), and for
  # reference-transaction a branch that does not exist yet.
  dir="$TMP_ROOT/$head-absent"
  build "$dir" "$head" none 0
  new=$(git -C "$dir" rev-parse work)
  for b in $BRANCHES; do
    cell rt create rt "$head" absent "$b" "$dir" "$ZERO $new refs/heads/$b"
    cell pp move absent "$head" absent "$b" "$dir" "refs/heads/work $new refs/heads/$b $UNSEEN" "file://$dir/x.git" url
    cell pp delete absent "$head" absent "$b" "$dir" "(delete) $ZERO refs/heads/$b $UNSEEN" "file://$dir/x.git" url
    cell pp create absent "$head" absent "$b" "$dir" "refs/heads/work $new refs/heads/$b $ZERO" "file://$dir/x.git" url
  done
  printf '@@CELLS %d %d\n' "$CELLS" "$FAILED"
}

echo "-- policy matrix (ADR 0027): reference-transaction and pre-push dispatchers --"

pids=()
for head in $HEAD_STATES; do
  run_head "$head" >"$TMP_ROOT/$head.out" 2>&1 &
  pids+=($!)
done
bad=0
for pid in "${pids[@]}"; do
  wait "$pid" || bad=1
done
total=0
failed=0
for head in $HEAD_STATES; do
  grep -v '^@@CELLS ' "$TMP_ROOT/$head.out"
  sum=$(grep '^@@CELLS ' "$TMP_ROOT/$head.out")
  if [[ -z "$sum" ]]; then
    echo "  FAIL  HEAD $head ended without a summary line"
    bad=1
    continue
  fi
  set -- $sum
  total=$((total + $2))
  failed=$((failed + $3))
done
[[ "$failed" -eq 0 && "$bad" -eq 0 ]] && printf '  ok    every cell matches the table\n'
echo
printf 'matrix: %d cells, %d differ from the table\n' "$total" "$failed"
[[ "$failed" -eq 0 && "$bad" -eq 0 ]]
