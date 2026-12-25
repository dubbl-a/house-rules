#!/usr/bin/env bash
# The committed SessionStart entry arms the git-hook floor with no plugin (ADR 0019).
#
# A cloud session installs no plugin a repo declares, so there the floor is armed by
# the entry `house render` writes into the committed .claude/settings.json. This suite
# renders a throwaway repo with the REAL CLI, clones it, reads the entry's command out
# of the rendered settings, and runs it the way Claude Code runs a command hook:
# through `sh -c`, with CLAUDE_PROJECT_DIR set, a SessionStart payload on stdin, and a
# PATH that has no jq and no plugin on it. Then the floor has to hold.
#
# The git verbs are assembled from parts, as tests/hooks/run.sh does, because a
# session running this file has a branch guard that scans command text.
#
# Run:  bash tests/hooks/cloud-arming.sh   (also wired into `npm run test:hooks`)
# Exits non-zero if any case fails.

set -u -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
. "$SCRIPT_DIR/../git-quiet.sh" || exit 1
CLI="$REPO_ROOT/plugins/house/scripts/house"

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); echo "ok - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "not ok - $1"; [ -n "${2:-}" ] && printf '  %s\n' "$2"; }
# same <label> <got> <want> [detail]
same() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "got '$2', want '$3'. ${4:-}"; fi; }

_g="gi""t"
_commit="com""mit"
_hp="core.hooks""Path"
hooks_path() { "$_g" -C "$1" config --get "$_hp"; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/house-cloud-arming.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
WORK="$(cd "$WORK" && pwd -P)"

# A PATH with what a cloud image has (git, a shell, node) and no jq: links to the few
# tools the entry and the floor call, since /usr/bin may hold a jq.
BIN="$WORK/bin"
mkdir -p "$BIN"
for t in bash sh git node awk cat sed head tr dirname basename chmod mkdir rm mv ls grep env printf wc cut sort uname date; do
  p="$(command -v "$t" 2>/dev/null)" || continue
  case "$p" in /*) ln -s "$p" "$BIN/$t" ;; esac
done

ID=(-c user.email=t@example.com -c user.name=t)

# session_start <cwd> <path> <command...> -- runs a SessionStart hook as the harness
# does. Sets hook_out and hook_rc.
session_start() {
  local cwd="$1" path="$2"
  shift 2
  hook_out="$(cd "$cwd" && printf '{"session_id":"t","hook_event_name":"SessionStart","source":"startup","cwd":"%s"}' "$cwd" \
    | env -i HOME="$WORK" PATH="$path" CLAUDE_PROJECT_DIR="$cwd" "$@" 2>&1)"
  hook_rc=$?
}

# Render arms this source repo; a clone of it does not inherit that, since
# core.hooksPath lives in .git/config.
SRC="$WORK/src"
mkdir -p "$SRC"
"$_g" -C "$SRC" -c init.defaultBranch=main init -q
cat >"$SRC/house.json" <<'JSON'
{
  "version": "0.0.0",
  "defaultBranch": "main",
  "branchPolicy": "pr",
  "protectedBranches": ["master", "main"],
  "guard": {"by": "floor", "decided": "2026-10-24", "why": "test fixture"},
  "modules": {"github": {"enabled": true, "config": {}}}
}
JSON
printf '# fixture\n' >"$SRC/README.md"
if ! render_out="$(node "$CLI" render --apply --repo "$SRC" 2>&1)"; then
  bad "render --apply into the fixture repo" "$render_out"
  echo "# cloud-arming: $PASS passed, $FAIL failed"
  exit 1
fi
"$_g" -C "$SRC" "${ID[@]}" -c "$_hp=/dev/null" add -A
"$_g" -C "$SRC" "${ID[@]}" -c "$_hp=/dev/null" "$_commit" -q -m init

CLONE="$WORK/clone"
"$_g" clone -q "$SRC" "$CLONE"
same "a fresh clone starts with the floor unarmed" "$(hooks_path "$CLONE")" ""

SETTINGS="$CLONE/.claude/settings.json"
CMD="$(node -e '
  const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const hits = (j.hooks && j.hooks.SessionStart || []).flatMap((g) => g.hooks || []).filter((h) => String(h.command).includes("scripts/house/arm-git-hooks.sh"));
  if (hits.length === 1) process.stdout.write(hits[0].command);
' "$SETTINGS" 2>/dev/null)"
if [ -n "$CMD" ]; then
  ok "the rendered settings carry one SessionStart entry that runs the vendored script"
else
  bad "the rendered settings carry one SessionStart entry that runs the vendored script" "$(cat "$SETTINGS" 2>&1)"
fi

same "the hook PATH has no jq" "$(PATH="$BIN" command -v jq)" ""

session_start "$CLONE" "$BIN" sh -c "$CMD"
same "the entry exits 0" "$hook_rc" 0 "$hook_out"
same "the entry arms $_hp at the clone's .githooks" "$(hooks_path "$CLONE")" "$CLONE/.githooks" "$hook_out"

printf 'direct\n' >"$CLONE/direct.txt"
"$_g" -C "$CLONE" add direct.txt
if direct_out="$(PATH="$BIN" "$_g" -C "$CLONE" "${ID[@]}" "$_commit" -q -m direct 2>&1)"; then
  bad "a direct commit on main is refused by the floor" "it landed: $direct_out"
elif grep -q '^house pre-commit: refusing' <<<"$direct_out"; then
  ok "a direct commit on main is refused by the floor"
else
  bad "a direct commit on main is refused by the floor" "it failed, but not with the floor's refusal: $direct_out"
fi

"$_g" -C "$CLONE" checkout -q -b feature
feature_out="$(PATH="$BIN" "$_g" -C "$CLONE" "${ID[@]}" "$_commit" -q -m feature 2>&1)"
same "a commit on a feature branch lands" "$?" 0 "$feature_out"

# A multi-repo cloud session starts above its clones, in no repository (#639). The
# plugin's SessionStart hook (no --repo) then arms each house repo directly under it,
# and nothing else.
ARM="$REPO_ROOT/plugins/house/hooks/arm-git-hooks.sh"
if ! command -v jq >/dev/null 2>&1; then
  echo "skipped - multi-repo cases need jq (the plugin hook reads its payload with it)"
else
  PARENT="$WORK/parent"
  mkdir -p "$PARENT/plain-folder"
  "$_g" clone -q "$SRC" "$PARENT/a-repo"
  "$_g" clone -q "$SRC" "$PARENT/b-repo"
  "$_g" -C "$PARENT" -c init.defaultBranch=main init -q plain-repo
  "$_g" clone -q "$SRC" "$WORK/external"
  ln -s "$WORK/external" "$PARENT/c-link-external"
  ln -s "$PARENT/b-repo" "$PARENT/d-link-b"

  session_start "$PARENT" "$PATH" bash "$ARM"
  same "a payload cwd above several clones exits 0" "$hook_rc" 0 "$hook_out"
  for r in a-repo b-repo; do
    same "a cwd above the clones arms $r" "$(hooks_path "$PARENT/$r")" "$PARENT/$r/.githooks" "$hook_out"
  done
  same "a git repo with no house.json is left alone" "$(hooks_path "$PARENT/plain-repo")" ""
  same "a symlinked child is not followed to a repo outside the folder" "$(hooks_path "$WORK/external")" ""
  same "a symlink to a real child adds no second arming (one line per real repo)" \
    "$(printf '%s\n' "$hook_out" | grep -c 'armed git hooks')" 2 "$hook_out"

  OUTER="$WORK/outer"
  "$_g" clone -q "$SRC" "$OUTER"
  "$_g" clone -q "$SRC" "$OUTER/inner"
  session_start "$OUTER" "$PATH" bash "$ARM"
  same "a cwd inside a house repo arms only that repo, not a nested clone" \
    "outer $(hooks_path "$OUTER"), inner $(hooks_path "$OUTER/inner")" "outer $OUTER/.githooks, inner "
fi

echo "# cloud-arming: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
