#!/usr/bin/env bash
# Exercises plugins/house/templates/pre-commit.d/20-secrets against real git
# staging, in a throwaway repo (mktemp -d) per case, so the hook's own behavior
# is proven before anything downstream trusts it. Positive control: a file the
# hook must block. Negative controls: an ordinary file, and an allowlisted file
# that matches a PIIPATTERNS entry on purpose, must both pass.
#
# The template is a scaffold the house pre-commit dispatcher runs from
# .githooks/pre-commit.d/; here it is installed as the whole hook, because what
# is under test is the script, not the dispatch (tests/githooks/run.sh covers
# that).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
. "$REPO_ROOT/tests/git-quiet.sh"
HOOK_SRC="$REPO_ROOT/plugins/house/templates/pre-commit.d/20-secrets"
fail=0

# Every repo lives under one root, removed on any exit, so a case that dies
# under set -e before its own rm -rf does not leave one behind (#708).
TMP_ROOT=$(mktemp -d)
trap 'rm -rf "$TMP_ROOT"' EXIT

new_repo() {
  local dir
  dir=$(mktemp -d "$TMP_ROOT/repo.XXXXXX")
  git -C "$dir" init -q
  git -C "$dir" config user.email "test@example.com"
  git -C "$dir" config user.name "pre-commit test"
  git -C "$dir" config commit.gpgsign false
  install -m 0755 "$HOOK_SRC" "$dir/.git/hooks/pre-commit"
  echo "$dir"
}

assert_blocked() {
  local repo="$1" msg="$2" out rc=0
  out=$(git -C "$repo" commit -q -m "$msg" 2>&1) || rc=$?
  if [ "$rc" -eq 0 ]; then
    echo "FAIL: $msg — pre-commit let a blocked file through"
    fail=1
  else
    echo "ok: $msg — refused"
  fi
}

assert_passed() {
  local repo="$1" msg="$2" out rc=0
  out=$(git -C "$repo" commit -q -m "$msg" 2>&1) || rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "FAIL: $msg — pre-commit blocked a file it should have let through"
    echo "$out"
    fail=1
  else
    echo "ok: $msg — passed"
  fi
}

# --- positive control: staging a fake .env must be refused ---
repo=$(new_repo)
echo "SECRET=1" > "$repo/.env"
git -C "$repo" add .env
assert_blocked "$repo" "stage a fake .env"
rm -rf "$repo"

# --- negative control: an ordinary file must pass ---
repo=$(new_repo)
echo "hello" > "$repo/README.md"
git -C "$repo" add README.md
assert_passed "$repo" "stage an ordinary file"
rm -rf "$repo"

# --- allowlisted file must pass despite matching a PIIPATTERNS entry ---
repo=$(new_repo)
mkdir -p "$repo/migrations"
echo "-- schema" > "$repo/migrations/001_init.sql"
git -C "$repo" add migrations/001_init.sql
assert_passed "$repo" "stage an allowlisted migrations/*.sql file"
rm -rf "$repo"

exit $fail
