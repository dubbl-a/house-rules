#!/usr/bin/env bash
# The branch-policy rule of ADR 0027 across its whole state space, through the real
# floor dispatchers (.githooks/reference-transaction and .githooks/pre-push): each
# cell feeds a dispatcher the stdin git would and reads its exit code.
#
# The expected answer comes from expect_refused below, which restates the ADR's
# table and never calls the hooks' code. For a branch B that is moved or pushed:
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
# The trusted source is B's own tip for reference-transaction; for pre-push it is
# the remote's commit when this clone has it, else refs/remotes/<remote>/B for a
# configured remote, else none.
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

STATES="pr pr+co direct none unreadable"
BRANCHES="honly sonly both neither master" # named by HEAD only, the source only, ...

# --- the table ----------------------------------------------------------------

policy_of() { printf '%s' "${1%+co}"; }
has_co() { [[ "$1" == *+co ]]; }
head_names() { # <head-state>
  case "$(policy_of "$1")" in
    pr | direct) printf 'main honly both' ;;
  esac
}

# expect_refused <op> <path> <head-state> <source-state> <branch>: true when the
# table says the dispatcher refuses this cell. <path> is `rt` for
# reference-transaction, or for pre-push `remote` (the remote's commit is here),
# `tracking` (a configured remote's tracking ref stands in) or `absent` (neither).
expect_refused() {
  local op="$1" path="$2" head="$3" src="$4" b="$5" policy names co=no
  [[ "$head" == unreadable ]] && return 0
  [[ "$op" == create ]] && return 1
  [[ "$path" == rt && "$op" == delete ]] && return 1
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
  [[ "$policy" == pr && " $names " == *" $b "* ]] || return 1
  [[ "$op" == docs && "$co" == yes && ( "$path" == rt || "$path" == remote ) ]] && return 1
  return 0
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

commit_all() { # <dir> <message>
  git -C "$1" add -A
  git -C "$1" commit -q -m "$2"
}

# build <dir> <head-state> <source-state> <with-branches>: a repo whose base commit
# carries the source manifest and the floor; a docs-only child of base; and HEAD on
# `work`, one commit ahead of base, carrying the HEAD manifest. Neither child is on a
# remote. When <with-branches> is 1, every name in BRANCHES is a branch at base, as is
# refs/remotes/origin/<b>, and refs/remotes/decoy/<b> is at a commit whose manifest
# gives the opposite answer, so a hook that reads the stand-in where it has the
# remote's own commit fails.
build() {
  local dir="$1" b opposite=pr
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
  manifest "$dir" "$3" '["main", "sonly", "both"]'
  commit_all "$dir" base
  if [[ "$4" -eq 1 ]]; then
    case "$3" in pr* | unreadable) opposite=direct ;; esac
    git -C "$dir" checkout -q -b decoy-src
    manifest "$dir" "$opposite" '["master", "main", "honly", "sonly", "both", "neither"]'
    commit_all "$dir" decoy
    for b in $BRANCHES; do
      git -C "$dir" branch -q "$b" base
      git -C "$dir" update-ref "refs/remotes/origin/$b" base
      git -C "$dir" update-ref "refs/remotes/decoy/$b" decoy-src
    done
  fi
  git -C "$dir" checkout -q -b docs-change base
  mkdir -p "$dir/docs"
  echo doc >"$dir/docs/x.md"
  commit_all "$dir" docs
  git -C "$dir" checkout -q -b work base
  manifest "$dir" "$2" '["main", "honly", "both"]'
  echo work >"$dir/work.txt"
  commit_all "$dir" work
}

# --- cells --------------------------------------------------------------------

CELLS=0
FAILED=0

# cell <op> <path> <payload> [pre-push args...]: one answer of one dispatcher, for the
# `head`, `src`, `b` and `dir` of run_head.
cell() {
  local op="$1" path="$2" payload="$3" hook=pre-push want=allowed got=allowed
  shift 3
  [[ "$path" == rt ]] && hook=reference-transaction && set -- prepared
  (cd "$dir" && printf '%s\n' "$payload" | bash "$dir/.githooks/$hook" "$@" >/dev/null 2>&1) || got=refused
  CELLS=$((CELLS + 1))
  expect_refused "$op" "$path" "$head" "$src" "$b" && want=refused
  if [[ "$want" != "$got" ]]; then
    FAILED=$((FAILED + 1))
    printf '  FAIL  %s %s (%s path) of %s, HEAD %s, source %s: want %s, got %s\n' \
      "$hook" "$op" "$path" "$b" "$head" "$src" "$want" "$got"
  fi
}

# push_cells <path> <remote-sha> <remote>: the pushes that move or delete `b`.
push_cells() {
  cell move "$1" "refs/heads/work $new refs/heads/$b $2" "$3" url
  cell delete "$1" "(delete) $ZERO refs/heads/$b $2" "$3" url
}

# run_head <head-state>: every cell for one HEAD state; prints its failures
# and, last, "@@CELLS <cells> <failed>".
run_head() {
  local head="$1" src dir tip new docs b
  for src in $STATES; do
    dir="$TMP_ROOT/$head-$src"
    build "$dir" "$head" "$src" 1
    tip=$(git -C "$dir" rev-parse base)
    new=$(git -C "$dir" rev-parse work)
    docs=$(git -C "$dir" rev-parse docs-change)
    for b in $BRANCHES; do
      cell move rt "$tip $new refs/heads/$b"
      cell docs rt "$tip $docs refs/heads/$b"
      cell delete rt "$tip $ZERO refs/heads/$b"
      push_cells remote "$tip" decoy
      cell docs remote "refs/heads/docs-change $docs refs/heads/$b $tip" decoy url
      push_cells tracking "$UNSEEN" origin
      cell docs tracking "refs/heads/docs-change $docs refs/heads/$b $UNSEEN" origin url
      cell create tracking "refs/heads/work $new refs/heads/$b $ZERO" origin url
    done
  done
  # No trusted source: an unconfigured remote (a URL), and for
  # reference-transaction a branch that does not exist yet.
  src=absent
  dir="$TMP_ROOT/$head-absent"
  build "$dir" "$head" none 0
  new=$(git -C "$dir" rev-parse work)
  for b in $BRANCHES; do
    cell create rt "$ZERO $new refs/heads/$b"
    push_cells absent "$UNSEEN" "file://$dir/x.git"
    cell create absent "refs/heads/work $new refs/heads/$b $ZERO" "file://$dir/x.git" url
  done
  printf '@@CELLS %d %d\n' "$CELLS" "$FAILED"
}

echo "-- policy matrix (ADR 0027): reference-transaction and pre-push dispatchers --"

pids=()
for head in $STATES; do
  run_head "$head" >"$TMP_ROOT/$head.out" 2>&1 &
  pids+=($!)
done
bad=0
for pid in "${pids[@]}"; do
  wait "$pid" || bad=1
done
total=0
failed=0
for head in $STATES; do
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
