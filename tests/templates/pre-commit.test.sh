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
  # The hook's own words, so a commit that failed for another reason is no pass.
  if [ "$rc" -eq 0 ] || [[ "$out" != *"refusing to stage"* ]]; then
    echo "FAIL: $msg — pre-commit let a blocked file through"
    echo "$out"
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

# --- .env.example stays allowed ---
repo=$(new_repo)
echo "KEY=placeholder" > "$repo/.env.example"
git -C "$repo" add .env.example
assert_passed "$repo" "stage .env.example"
rm -rf "$repo"

# --- #966: the wider .env pattern leaves a placeholder for one environment alone ---
repo=$(new_repo)
echo "KEY=placeholder" > "$repo/.env.production.example"
git -C "$repo" add .env.production.example
assert_passed "$repo" "stage .env.production.example"
rm -rf "$repo"

# --- #966: more than one suffix after .env ---
repo=$(new_repo)
echo "SECRET=1" > "$repo/.env.production.local"
git -C "$repo" add .env.production.local
assert_blocked "$repo" "stage .env.production.local"
rm -rf "$repo"

# --- #966: git quotes a non-ASCII path unless asked for NUL-separated names ---
repo=$(new_repo)
echo "a,b" > "$repo/sécret.csv"
git -C "$repo" add "sécret.csv"
assert_blocked "$repo" "stage a .csv with a non-ASCII name"
rm -rf "$repo"

# --- #966: a rename onto a blocked path ---
repo=$(new_repo)
printf 'one\ntwo\nthree\n' > "$repo/notes.txt"
git -C "$repo" add notes.txt
git -C "$repo" commit -q -m seed
git -C "$repo" mv notes.txt dump.sql
assert_blocked "$repo" "rename a tracked file to dump.sql"
rm -rf "$repo"

# --- #966: a type change (file to symlink) at a blocked path ---
repo=$(new_repo)
echo "a,b" > "$repo/data.csv"
git -C "$repo" add data.csv
git -C "$repo" commit -q --no-verify -m seed
rm "$repo/data.csv"
ln -s elsewhere "$repo/data.csv"
git -C "$repo" add data.csv
assert_blocked "$repo" "turn a tracked data.csv into a symlink"
rm -rf "$repo"

# --- #966: a git diff that fails stops the commit ---
# Run directly: git puts its own exec path first on a hook's PATH, so a stand-in
# git is only reachable this way.
repo=$(new_repo)
echo "hello" > "$repo/README.md"
git -C "$repo" add README.md
mkdir "$repo/shim"
printf '#!/usr/bin/env bash\n[ "$1" = diff ] && { echo "fatal: simulated diff failure" >&2; exit 128; }\nexec "%s" "$@"\n' \
  "$(command -v git)" > "$repo/shim/git"
chmod +x "$repo/shim/git"
rc=0
out=$(cd "$repo" && PATH="$repo/shim:$PATH" bash "$HOOK_SRC" 2>&1) || rc=$?
if [ "$rc" -eq 0 ]; then
  echo "FAIL: a failing git diff — pre-commit passed without having read the staged files"
  echo "$out"
  fail=1
else
  echo "ok: a failing git diff — refused"
fi
rm -rf "$repo"

# --- #965: the one-pass filter must not pass files a broken pattern left unread ---
repo=$(new_repo)
awk '{ print } /^PIIPATTERNS=\($/ { print "  \047[\047" }' "$HOOK_SRC" > "$repo/.git/hooks/pre-commit"
echo "hello" > "$repo/README.md"
git -C "$repo" add README.md
rc=0
out=$(git -C "$repo" commit -q -m "broken pattern" 2>&1) || rc=$?
if [ "$rc" -eq 0 ] || [[ "$out" != *"entry in PIIPATTERNS"* ]]; then
  echo "FAIL: a pattern grep rejects — pre-commit did not refuse"
  echo "$out"
  fail=1
else
  echo "ok: a pattern grep rejects — refused"
fi
rm -rf "$repo"

# --- the same for the allowlist (#984) ---
repo=$(new_repo)
awk '{ print } /^ALLOWLIST=\($/ { print "  \047[\047" }' "$HOOK_SRC" > "$repo/.git/hooks/pre-commit"
echo "a,b" > "$repo/data.csv"
git -C "$repo" add data.csv
rc=0
out=$(git -C "$repo" commit -q -m "broken allowlist" 2>&1) || rc=$?
if [ "$rc" -eq 0 ] || [[ "$out" != *"entry in ALLOWLIST"* ]]; then
  echo "FAIL: an allowlist entry grep rejects — pre-commit did not refuse"
  echo "$out"
  fail=1
else
  echo "ok: an allowlist entry grep rejects — refused"
fi
rm -rf "$repo"

# --- a name that is not valid UTF-8, which grep skips in a UTF-8 locale ---
# Staged through the index, since a Mac's disk refuses such a name.
repo=$(new_repo)
blob=$(echo "a,b" | git -C "$repo" hash-object -w --stdin)
printf '100644 %s\tcaf\351.csv\0' "$blob" | git -C "$repo" update-index -z --index-info
rc=0
out=$(cd "$repo" && LC_ALL=C.UTF-8 bash "$HOOK_SRC" 2>&1) || rc=$?
if [ "$rc" -eq 0 ] || [[ "$out" != *"refusing to stage"* ]]; then
  echo "FAIL: a .csv name that is not UTF-8 — pre-commit let a blocked file through"
  echo "$out"
  fail=1
else
  echo "ok: a .csv name that is not UTF-8 — refused"
fi
rm -rf "$repo"

# --- #1074: a linked worktree's commit runs the main checkout's hook ----------
self=.githooks/pre-commit.d/20-secrets

# Sets `main`, whose core.hooksPath holds the hook, and `wt`, a linked worktree of
# it on a branch. Both track $self; only the main checkout's copy runs.
new_worktree() {
  main=$(new_repo)
  rm "$main/.git/hooks/pre-commit"
  mkdir -p "$main/.githooks/pre-commit.d"
  install -m 0755 "$HOOK_SRC" "$main/.githooks/pre-commit"
  cp "$HOOK_SRC" "$main/$self"
  git -C "$main" add .githooks
  git -C "$main" commit -q -m seed
  git -C "$main" config core.hooksPath "$main/.githooks"
  wt="$main-wt"
  git -C "$main" worktree add -q -b try "$wt"
}

add_line() { # <file> <array name> <line>
  LINE="$3" awk -v open="$2=(" '{ print } $0 == open { print ENVIRON["LINE"] }' "$1" >"$1.new"
  mv "$1.new" "$1"
}

schema_line="  '^db/schema\\.sql\$' # structure only"
add_schema() { mkdir -p "$wt/db" && echo "-- schema" >"$wt/db/schema.sql" && git -C "$wt" add db/schema.sql; }

new_worktree
add_schema
assert_blocked "$wt" "worktree: a .sql with no ALLOWLIST line"
add_line "$wt/$self" ALLOWLIST "$schema_line"
assert_blocked "$wt" "worktree: an ALLOWLIST line that is not staged"
git -C "$wt" add "$self"
assert_passed "$wt" "worktree: a file and its staged ALLOWLIST line together"

# The union: a branch that lacks a pattern of the main checkout's cannot drop it.
new_worktree
add_line "$main/$self" PIIPATTERNS "  '\\.private\$'"
cp "$main/$self" "$main/.githooks/pre-commit"
echo x >"$wt/notes.private"
git -C "$wt" add notes.private
assert_blocked "$wt" "worktree: a pattern only the main copy has"

new_worktree
add_line "$wt/$self" PIIPATTERNS "  '\\.private\$'"
echo x >"$wt/notes.private"
git -C "$wt" add notes.private "$self"
assert_blocked "$wt" "worktree: a pattern only the branch's staged copy has"

# The staged copy is read as text, so nothing in it runs. The one good entry shows
# that it was read.
new_worktree
add_schema
ran="$main-ran"
add_line "$wt/$self" ALLOWLIST "  \$(touch '$ran.bare')"
add_line "$wt/$self" ALLOWLIST "  \"\$(touch '$ran.double')\""
add_line "$wt/$self" ALLOWLIST "  'x\$(touch $ran.single)'"
add_line "$wt/$self" PIIPATTERNS "\$(touch '$ran.pii')"
printf 'touch "%s"\n' "$ran.top" >>"$wt/$self"
add_line "$wt/$self" ALLOWLIST "$schema_line"
git -C "$wt" add "$self"
assert_passed "$wt" "worktree: a staged copy holding commands"
if compgen -G "$ran*" >/dev/null; then
  echo "FAIL: a staged copy holding commands — one of them ran"
  fail=1
else
  echo "ok: a staged copy holding commands — none ran"
fi

# The layout around a list may vary, and one list never runs into the next.
new_worktree
sed "s/^PIIPATTERNS=(\$/PIIPATTERNS=( # Project files/" "$wt/$self" | awk '{ print } /^PIIPATTERNS=\(/ { print "  \047\\.private$\047" }' >"$wt/$self.new"
mv "$wt/$self.new" "$wt/$self"
echo x >"$wt/notes.private"
git -C "$wt" add notes.private "$self"
assert_blocked "$wt" "worktree: a comment after the opening ("

for close in '  )' '# never closed'; do
  new_worktree
  printf "ALLOWLIST=(\n  '^db/schema\\.sql\$'\n%s\nOTHER=(\n  '\\.csv\$'\n)\n" "$close" >"$wt/$self"
  echo "a,b" >"$wt/data.csv"
  git -C "$wt" add data.csv "$self"
  assert_blocked "$wt" "worktree: another array after ALLOWLIST ($close)"
done

# A list with no closing ) adds nothing.
new_worktree
add_schema
printf 'ALLOWLIST=(\n%s\n' "$schema_line" >"$wt/$self"
git -C "$wt" add "$self"
assert_blocked "$wt" "worktree: a staged list that never closes"

# So does a missing file, and the main copy's lists still apply.
new_worktree
git -C "$wt" rm -q "$self"
echo "a,b" >"$wt/data.csv"
git -C "$wt" add data.csv
assert_blocked "$wt" "worktree: no copy of the file, a .csv"
git -C "$wt" rm -q --cached data.csv
assert_passed "$wt" "worktree: no copy of the file, its deletion alone"

exit $fail
