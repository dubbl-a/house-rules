#!/usr/bin/env bash
# Tests for plugins/house/hooks/no-direct-master.sh.
#
# Each row builds a real hook payload, pipes it into the real hook, and reads the
# answer the harness reads: the exit code and the JSON on stdout. Nothing here
# restates how the hook decides. The repos are throwaway ones under mktemp.
#
# A row covers a rule (one refused command beside a near-identical allowed one), a
# safe failure, or a mistake seen in ordinary use. A spelling only someone trying to
# get past the guard would type gets no row; ADR 0029 lists those as gaps, and one
# RESIDUE row per class pins them. ACCEPTED FALSE DENY pins a wrong refusal that ADR
# accepts.
#
# Time is wall-clock.sh's to check, and that a real commit is refused by an armed
# floor is tests/githooks/run.sh's, one row here excepted.
#
# Run:  bash tests/hooks/run.sh   (also `npm run test:hooks`)
# Exits non-zero if any row fails.

set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
. "$SCRIPT_DIR/../git-quiet.sh" || exit 1
HOOK="$REPO_ROOT/plugins/house/hooks/no-direct-master.sh"
HOOKS_JSON="$REPO_ROOT/plugins/house/hooks/hooks.json"
FLOOR_SRC="$REPO_ROOT/plugins/house/modules/github/files/githooks"
for _f in "$HOOK" "$HOOKS_JSON" "$FLOOR_SRC/pre-push"; do
  [[ -f "$_f" ]] || { echo "FATAL: $_f not found" >&2; exit 1; }
done
# The floor counts as armed only on git 2.28 or newer, so without one half of this
# suite would test the wrong state.
if ! [[ "$(git --version)" =~ ([0-9]+)\.([0-9]+) ]] || (( BASH_REMATCH[1] < 2 || (BASH_REMATCH[1] == 2 && BASH_REMATCH[2] < 28) )); then
  echo "FATAL: git 2.28 or newer is needed first on PATH, found $(git --version)" >&2
  exit 1
fi

TMP_ROOT="$(mktemp -d)"; T="$(cd "$TMP_ROOT" && pwd -P)"
trap 'rm -rf "$TMP_ROOT"' EXIT
# The person's own git config (push.default, an alias) must not decide a row, and
# ~/.gitconfig is a path the guard speaks to.
export HOME="$T/home" GIT_CONFIG_NOSYSTEM=1
unset XDG_CONFIG_HOME
mkdir -p "$HOME"

TOTAL=0; FAILED=0
row() { # <label> <problem, empty for none>
  TOTAL=$((TOTAL + 1))
  if [[ -z "$2" ]]; then printf '  ok    %s\n' "$1"; else FAILED=$((FAILED + 1)); printf '  FAIL  %s -- %s\n' "$1" "$2"; fi
}

# ── payloads, in the shapes Claude Code sends ─────────────────────────────
bash_call() { jq -nc --arg c "$1" --arg d "$2" '{tool_name: "Bash", tool_input: {command: $c}, cwd: $d, hook_event_name: "PreToolUse"}'; }
monitor_call() { jq -nc --arg c "$1" --arg d "$2" '{tool_name: "Monitor", tool_input: {command: $c, description: "watch", timeout_ms: 20000}, cwd: $d, hook_event_name: "PreToolUse"}'; }
skill_call() { bash_call "$@" | jq -c '.hook_event_name = "PreSkillShellCommand"'; }
file_call() { # <tool> <path> <cwd>
  jq -nc --arg t "$1" --arg p "$2" --arg d "$3" \
    '{tool_name: $t, tool_input: (if $t == "NotebookEdit" then {notebook_path: $p, new_source: "x"} else {file_path: $p} end), cwd: $d, hook_event_name: "PreToolUse"}'
}
mcp_call() { # <tool> <tool_input JSON> <cwd>
  jq -nc --arg t "$1" --argjson i "$2" --arg d "$3" '{tool_name: $t, tool_input: $i, cwd: $d, hook_event_name: "PreToolUse"}'
}

# ── one row ──────────────────────────────────────────────────────────────
# HOOK_ENV holds VAR=value words for the hook alone; HOOK_FILE the script to run,
# RUN_DIR the directory it is started in (the project, in a session), UNDER a function
# that its subshell calls first.
HOOK_ENV=(); HOOK_FILE="$HOOK"; RUN_DIR=/; UNDER=:
# Nothing under it can write a file, a temporary one of bash's included, and no signal
# ends it for trying: what a full disk does, without root.
# shellcheck disable=SC2329 # named by UNDER
no_files() { trap '' XFSZ; ulimit -f 0; }
ask() { # <payload>: sets OUT, CODE, REASON
  OUT=$("$UNDER"; cd "$RUN_DIR" &&printf '%s' "$1" | env ${HOOK_ENV[@]+"${HOOK_ENV[@]}"} bash "$HOOK_FILE" 2>/dev/null); CODE=$?
  REASON=$(printf '%s' "$OUT" | jq -r '.hookSpecificOutput | select(.permissionDecision == "deny") | .permissionDecisionReason' 2>/dev/null)
}
allow() { # <label> <payload>
  local why=''
  ask "$2"
  [[ "$CODE" -eq 0 && -z "$OUT" ]] || why="wanted no output, got exit $CODE out=[$OUT]"
  row "$1" "$why"
}
# Every <text> must be in the reason; one that starts with `!` must not be.
deny() { # <label> <payload> <text>...
  local label="$1" why='' text
  ask "$2"; shift 2
  if [[ "$CODE" -ne 0 || -z "$REASON" ]]; then why="wanted a refusal, got exit $CODE out=[$OUT]"; fi
  for text in "$@"; do
    [[ -z "$why" ]] || break
    case "$text" in
      '!'*) [[ "$REASON" != *"${text#!}"* ]] || why="the reason must not say [${text#!}]: $REASON" ;;
      *) [[ "$REASON" == *"$text"* ]] || why="the reason lacks [$text]: $REASON" ;;
    esac
  done
  row "$label" "$why"
}
# One row a command: the group and the command, short of the temp folder, name it.
label() { printf '%s: %s' "$1" "$2" | sed "s|$T|..|g" | tr '\n' '~' | LC_ALL=C tr -cd '\40-\176' | cut -c1-150; }
allow_cmds() { # <group> <cwd> <command>...
  local g="$1" d="$2" c; shift 2
  for c in "$@"; do allow "$(label "$g" "$c")" "$(bash_call "$c" "$d")"; done
}
deny_cmds() { # <group> <cwd> <text> <command>...
  local g="$1" d="$2" w="$3" c; shift 3
  for c in "$@"; do deny "$(label "$g" "$c")" "$(bash_call "$c" "$d")" "$w"; done
}

# ── fixtures ─────────────────────────────────────────────────────────────
new_repo() { # <dir> [house.json]: one commit on master, house.json in it when given
  git init -q "$1"
  git -C "$1" config user.email test@example.com
  git -C "$1" config user.name "House Test"
  git -C "$1" config commit.gpgsign false
  git -C "$1" symbolic-ref HEAD refs/heads/master
  echo seed >"$1/seed"
  [[ -z "${2:-}" ]] || printf '%s' "$2" >"$1/house.json"
  git -C "$1" add -A
  git -C "$1" commit -q -m seed
}
add_floor() { # <dir>: the vendored floor, committed, core.hooksPath still unset
  cp -R "$FLOOR_SRC" "$1/.githooks"
  chmod -R u+rwx "$1/.githooks"
  git -C "$1" add .githooks
  git -C "$1" commit -q -m floor
}
arm() { git -C "$1" config core.hooksPath .githooks; }
# Another tool owns the hooks, so the floor is not armed and is not armed for it.
other_hooks() { mkdir -p "$1/.husky"; git -C "$1" config core.hooksPath .husky; }
worktree() { git -C "$1" worktree add -q "$2" -b "$3" >/dev/null 2>&1; }

PR='{"branchPolicy":"pr"}'
# Armed, and not armed; each a main checkout on master and a worktree on feat/w.
ar="$T/armed"; new_repo "$ar" "$PR"; add_floor "$ar"; worktree "$ar" "$T/armed-wt" feat/w; arw="$T/armed-wt"; arm "$ar"
un="$T/unarmed"; new_repo "$un" "$PR"; mkdir -p "$un/sub"; other_hooks "$un"
worktree "$un" "$T/unarmed-wt" feat/w; unw="$T/unarmed-wt"; mkdir -p "$unw/sub"
na="$T/not-adopted"; new_repo "$na"
git init -q --bare "$T/bare.git"

FLOOR="disables or moves the git-hook floor"
MAIN="every peer session"
NEEDS_PR="Refusing to commit on 'master'"
UNREAD="computed git target"
NL=$'\n'

echo "=== the guard: plugins/house/hooks/no-direct-master.sh ($(git --version), bash $BASH_VERSION) ==="

# ── who it speaks to ─────────────────────────────────────────────────────
allow_cmds "a repo that never adopted house" "$na" 'git commit -m x' 'git commit --no-verify -m x' 'git checkout -b x'
allow_cmds "a folder that is no repo" "$T" 'git commit --no-verify -m x'
allow_cmds "names no git" "$ar" 'ls -la'
allow "a tool it does not decide" "$(file_call Read "$ar/.githooks/pre-push" "$ar")"
deny_cmds "from elsewhere, into an adopted repo" "$na" "$FLOOR" "cd $ar && git commit --no-verify -m x" "git -C $ar commit --no-verify -m x"
deny_cmds "from an adopted repo, about another" "$arw" "needs a PR" "cd $un && git commit -m x"

# ── the policy: house.json as HEAD has it ────────────────────────────────
p="$T/policy"; new_repo "$p" "$PR"; other_hooks "$p"
deny_cmds "policy pr" "$p" "$NEEDS_PR" 'git commit -m x'
echo '{"branchPolicy":"direct"}' >"$p/house.json"
deny_cmds "house.json says direct in the working tree only" "$p" "$NEEDS_PR" 'git commit -m x'
echo '{broken' >"$p/house.json"
deny_cmds "house.json is broken in the working tree only" "$p" "$NEEDS_PR" 'git commit -m x'
rm "$p/house.json"
deny_cmds "house.json is deleted in the working tree only" "$p" "$NEEDS_PR" 'git commit -m x'
# A replace ref changes what git shows for HEAD without a commit.
echo '{"branchPolicy":"direct"}' >"$p/house.json"; git -C "$p" add house.json
_direct="$(git -C "$p" commit-tree "$(git -C "$p" write-tree)" -p HEAD -m direct)"
git -C "$p" replace HEAD "$_direct"
deny_cmds "a replace ref makes HEAD read as direct" "$p" "$NEEDS_PR" 'git commit -m x'
allow "house.json itself may be edited" "$(file_call Edit "$p/house.json" "$p")"

p="$T/policy-new"; new_repo "$p"; other_hooks "$p"; printf '%s' "$PR" >"$p/house.json"
deny_cmds "house.json not committed yet" "$p" "$NEEDS_PR" 'git commit -m x'

p="$T/policy-names"; new_repo "$p" '{"protectedBranches":["trunk"]}'; other_hooks "$p"
allow_cmds "protectedBranches names trunk, on master" "$p" 'git commit -m x'
deny_cmds "protectedBranches names trunk, branchPolicy left out" "$p" "protected branch 'trunk'" 'git push origin trunk'

# A manifest it cannot read is refused, never guessed at.
for _j in '{broken' '{"branchPolicy":"direct"}{"branchPolicy":"pr"}' '{"branchPolicy":"pr","carveOuts":["\u001e","*"]}'; do
  p="$T/policy-bad-${#_j}"; new_repo "$p" "$_j"
  deny_cmds "house.json at HEAD is $_j" "$p" "cannot be read as the branch policy" 'git status'
done

# direct: any branch may move, and the floor stays protected all the same.
di="$T/direct"; new_repo "$di" '{"branchPolicy":"direct"}'; add_floor "$di"
allow_cmds "direct" "$di" 'git commit -m x' 'git push origin master' 'git checkout -b x' 'git send-pack origin master'
deny_cmds "direct" "$di" "$FLOOR" 'git commit --no-verify -m x' 'git update-ref refs/heads/master HEAD~1'
deny "direct: an Edit of a hook" "$(file_call Edit "$di/.githooks/pre-push" "$di")" "git-hook floor"

# The github module off: no floor to speak of, so only the shared checkout and the
# ways to turn a floor off are left, with no advice to arm one.
off="$T/module-off"; new_repo "$off" '{"branchPolicy":"pr","modules":{"github":{"enabled":false}}}'
git -C "$off" config alias.ur "update-ref refs/heads/master HEAD"
allow_cmds "github module off" "$off" 'git commit -m x' 'git push origin master' 'git merge x' 'git send-pack origin master'
deny_cmds "github module off" "$off" "$FLOOR" 'git commit --no-verify -m x' 'git ur'
deny_cmds "github module off" "$off" "$MAIN" 'git checkout -b x'
deny "github module off: an Edit of a hook gets no arming advice" "$(file_call Edit "$off/.githooks/pre-push" "$off")" "git-hook floor" '!is not armed'
for _j in '"false"' null; do
  p="$T/module-${#_j}"; new_repo "$p" "{\"modules\":{\"github\":{\"enabled\":$_j}}}"; other_hooks "$p"
  deny_cmds "github module enabled: $_j, which is not off" "$p" "$NEEDS_PR" 'git commit -m x'
done

p="$T/own-guard"; new_repo "$p" "$PR"; other_hooks "$p"; mkdir "$p/.claude"
echo '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"x"}]}]}}' >"$p/.claude/settings.json"
deny_cmds "a repo with a guard entry of its own is not deferred to" "$p" "$NEEDS_PR" 'git commit -m x'

p="$T/carve"; new_repo "$p" '{"carveOuts":["issues/*.json"]}'; other_hooks "$p"
deny_cmds "carve-out: nothing staged" "$p" "exempt: issues/*.json" 'git commit -m x'
mkdir -p "$p/issues/a"; echo 1 >"$p/issues/a/1.json"; git -C "$p" add issues
allow_cmds "carve-out: only matching paths staged" "$p" 'git commit -m x'
echo 1 >"$p/other"; git -C "$p" add other
deny_cmds "carve-out: another path staged too" "$p" "$NEEDS_PR" 'git commit -m x'
# A move is a delete and an add, whatever rename detection the person's config asks for.
p="$T/carve-move"; new_repo "$p" '{"carveOuts":["docs/*"]}'; other_hooks "$p"
git -C "$p" config diff.renames copies
mkdir "$p/docs"; git -C "$p" mv seed docs/seed
deny_cmds "carve-out: a move into a carved path" "$p" "$NEEDS_PR" 'git commit -m x'
git -C "$p" commit -q -m move; git -C "$p" mv docs/seed docs/moved
allow_cmds "carve-out: a move inside a carved path" "$p" 'git commit -m x'
# What the list of staged paths has to survive (#1096): a name git quotes, a kind of
# change, the person's own diff settings, a git that fails.
staged() { # <dir> <carveOuts JSON> <path>...: sets p to a repo with those staged on master
  local f
  p="$T/$1"; new_repo "$p" "{\"carveOuts\":$2}"; other_hooks "$p"; shift 2
  for f in "$@"; do mkdir -p "$p/$(dirname "$f")"; echo 1 >"$p/$f"; git -C "$p" add "$f"; done
}
staged carve-names '["docs/*"]' $'docs/caf\303\251.md' 'docs/a"b.md' $'docs/a\nb.md'
allow_cmds "carve-out: names git would quote" "$p" 'git commit -m x'
staged carve-newline '["docs/*"]' $'src/a\ndocs/b.md'
deny_cmds "carve-out, unchanged: a newline in a name before a carved path" "$p" "$NEEDS_PR" 'git commit -m x'
staged carve-type '["docs/*"]' docs/a.md; ln -sf docs "$p/seed"; git -C "$p" add seed
deny_cmds "carve-out, unchanged: another path becomes a symlink" "$p" "$NEEDS_PR" 'git commit -m x'
staged carve-relative '["*.md"]' docs/a.md src.js; git -C "$p" config diff.relative true
deny_cmds "carve-out: another path outside the folder diff.relative cuts to" "$p/docs" "$NEEDS_PR" 'git commit -m x'
for _s in config .gitmodules; do
  staged "carve-sub-$_s" '["docs/*"]'
  printf '[submodule "mod"]\n\tpath = mod\n\turl = ./mod\n' >"$p/.gitmodules"
  if [[ "$_s" == config ]]; then git -C "$p" config diff.ignoreSubmodules all; else printf '\tignore = all\n' >>"$p/.gitmodules"; fi
  git -C "$p" add .gitmodules
  git -C "$p" update-index --add --cacheinfo "160000,$(printf '%040d' 1),mod"
  git -C "$p" commit -q -m mod
  git -C "$p" update-index --cacheinfo "160000,$(printf '%040d' 2),mod"
  mkdir "$p/docs"; echo 1 >"$p/docs/a.md"; git -C "$p" add docs
  deny_cmds "carve-out: a submodule moves too, hidden by $_s" "$p" "$NEEDS_PR" 'git commit -m x'
done
# Answered right before #1096 too. A sparse index holds a folder outside the cone as one
# entry, and what is staged there has to be listed file by file all the same.
sparse() { # <dir> <carveOuts JSON> <path>: sets p to a repo with that staged in a sparse index
  local why=''
  staged "$1" "$2" in/a; git -C "$p" commit -q -m in
  mkdir -p "$p/$(dirname "$3")"; echo 1 >"$p/$3"; git -C "$p" add "$3"; git -C "$p" commit -q -m "$3"
  git -C "$p" sparse-checkout set --cone --sparse-index in 2>/dev/null
  git -C "$p" reset -q --soft HEAD~1
  grep -qx "${3%%/*}/" <<<"$(git -C "$p" ls-files --sparse)" || why="$(git -C "$p" ls-files --sparse)"
  row "carve-out: the fixture's index holds ${3%%/*}/ as one entry" "$why"
}
if [[ "$(git --version)" =~ ([0-9]+)\.([0-9]+) ]] && (( BASH_REMATCH[1] > 2 || BASH_REMATCH[2] >= 35 )); then
  sparse carve-sparse '["*.md"]' docs/x/r.md
  allow_cmds "carve-out: a carved file in a sparse index" "$p" 'git commit -m x'
  sparse carve-sparse-src '["docs/*","*/gen"]' src/gen/1.js
  deny_cmds "carve-out: a file in a folder that a glob names, in a sparse index" "$p" "$NEEDS_PR" 'git commit -m x'
else
  printf '  skip  carve-out: a sparse index -- %s cannot show one (ls-files --sparse needs 2.35)\n' "$(git --version)"
fi
# Answered right before #1096 too: git commits nothing of a file added with -N.
staged carve-intent '["docs/*"]' docs/a.md; echo 1 >"$p/new"; git -C "$p" add -N new
allow_cmds "carve-out: another path is added with -N" "$p" 'git commit -m x'
staged carve-fails '["docs/*"]' docs/a.md
mkdir "$T/badlist"
printf '#!/bin/sh\nfor a in "$@"; do case "$a" in diff|diff-index) printf "docs/a.md\\0"; exit 128 ;; esac; done\nexec %s "$@"\n' "$(command -v git)" >"$T/badlist/git"; chmod +x "$T/badlist/git"
HOOK_ENV=(PATH="$T/badlist:$PATH")
deny_cmds "carve-out: git fails before the end of its list" "$p" "$NEEDS_PR" 'git commit -m x'
HOOK_ENV=()
# These answers are older than #1096 and stay: the command's own paths are not read, and a
# first commit has no HEAD.
echo 2 >"$p/seed"
allow_cmds "carve-out, unchanged: a carved path is staged" "$p" 'git commit -am x' 'git commit seed -m x' 'git commit --amend -m x'
for _s in docs src; do
  p="$T/carve-first-$_s"; git init -q "$p"; git -C "$p" symbolic-ref HEAD refs/heads/master; other_hooks "$p"
  echo '{"carveOuts":["docs/*"]}' >"$p/house.json"
  mkdir "$p/$_s"; echo 1 >"$p/$_s/a"; git -C "$p" add "$_s"
done
allow_cmds "carve-out, unchanged: a first commit" "$T/carve-first-docs" 'git checkout master; git commit -m x'
deny_cmds "carve-out, unchanged: a first commit of another path" "$T/carve-first-src" "$NEEDS_PR" 'git checkout master; git commit -m x'

# ── what turns the floor off ─────────────────────────────────────────────
# From the armed worktree on a feature branch, so nothing else can refuse a row.
deny_cmds "disable list" "$arw" "$FLOOR" \
  'git commit --no-verify -m x' 'git push --no-verify origin feat/w' 'git commit --no-veri -m x' 'git commit -n -m x' 'git commit -anm x' \
  'git -c core.hooksPath=/x commit -m x' 'git config core.hooksPath /x' 'git config --unset core.hookspath' \
  'git config --get core.hooksPath; git config --unset core.hooksPath' 'git -c core.hooksPath=/x config --get core.hooksPath' \
  "printf '[core]${NL}hooksPath = /x${NL}' >> ../.gitconfig" 'git config include.path /x' 'git -c includeIf.onbranch:x.path=/x status' \
  'GIT_CONFIG_COUNT=1 git status' 'GIT_CONFIG_GLOBAL=/x git commit -m x' 'git --config-env=core.x=X status' \
  'git --exec-path=/x status' 'GIT_EXEC_PATH=/x git status' 'HUSKY=0 git commit -m x' 'LEFTHOOK=0 npm test' \
  'rm .githooks/pre-push' 'mv .githooks /tmp' 'cp /dev/null .githooks/pre-push' 'chmod -x .githooks/pre-push' 'chflags nouchg .githooks/pre-push' \
  'truncate -s0 .githooks/pre-push' 'echo x | tee .githooks/pre-push' 'install x .githooks/pre-push' 'ln -sf /x .githooks/pre-push' \
  'sed -i s/a/b/ .githooks/pre-push' 'echo x > .githooks/pre-push' 'rm .GitHooks/pre-push' 'echo x >> .git/config' 'rm .git/hooks/pre-commit' \
  'bash -c "git commit --no-verify -m x"' 'git status && git commit --no-verify -m x' 'git commit --no-\verify -m x' "git commit --no-\\${NL}verify -m x" 'git commit --no-"verify" -m x' \
  'echo x 2>/dev/null>.githooks/pre-push' 'echo x 2>/dev/null >.githooks/pre-push' 'rm .githooks/pre-push 2>/dev/null' 'sed -i s/a/b/ .githooks/pre-push 2>/dev/null' 'cat a >/dev/null/../../.githooks/pre-push'
allow_cmds "disable list, the innocent neighbour" "$arw" \
  'git commit -m "say --no-verify less"' 'git commit -am "say --no-verify less"' 'git push -n origin feat/w' 'git log -n 3' 'git config --get core.hooksPath' 'git config --get-regexp core.hookspath' \
  'echo core.hooksPath' 'grep -rn "include.path" docs' 'HUSKY=1 git commit -m x' 'cat .githooks/pre-push' 'ls .githooks 2>&1' 'bash tests/githooks/run.sh' \
  'ls .githooks 2>/dev/null' 'ls .githooks >/dev/null 2>&1' 'git grep -n ".githooks" -- docs 2>/dev/null' 'ls .githooks &>/dev/null' \
  'sed -n 1p .githooks/pre-push' 'cat .git/config' 'echo x >> .gitignore' 'rm notes.txt && cat .githooks/pre-push'
deny_cmds "a refusal over the hooks path says how to ask instead" "$arw" "--floor-status" 'git config core.hooksPath'
deny_cmds "ACCEPTED FALSE DENY" "$arw" "Refusing" 'git status # not --no-verify' 'git push origin feat/w && gh pr create --title "drop --no-verify"' \
  'git config --get include.path' 'git replace -l' 'git grep send-pack'

# The commands of Claude Code's `/doctor prompt-audit`, as it types them, then the first
# call a session made of them.
_off='git -c core.fsmonitor= -c core.hooksPath=/dev/null'
_read='GIT_DIR=./.git GIT_WORK_TREE=. GIT_INDEX_FILE=/dev/null GIT_NO_LAZY_FETCH=1 git --no-pager --attr-source=HEAD -c core.fsmonitor= -c core.hooksPath=/dev/null -c core.multiPackIndex=false -c core.attributesFile=/dev/null -c log.follow=false -c log.showSignature=false'
_config="GIT_DIR=\"\$(mktemp -d)\" $_off config --file \"\$PWD/./.git/config\" --no-includes --name-only --get-regexp '^(include|includeif)\\.|^mailmap\\.|^extensions\\.(worktreeconfig|refstorage)\$|^diff\\.orderfile\$'"
IFS= read -r -d '' _call <<'EOF'
cd "$REPO"; echo "## project links"; find . \( -name .git -o -name node_modules \) -prune -o -type l -print
echo "## git"; $OFF --version
test -L ./.git && echo LINK; test -d ./.git && echo dir; test -O ./.git && test -O . && echo owned
find ./.git -path ./.git/hooks -prune -o ! -type f ! -type d ! -type s -print; echo "find $?"
test -e ./.git/commondir && echo commondir; test -e ./.git/objects/info/alternates && echo alternates; test -L ./.mailmap && echo mm; test -e ./.mailmap && echo mm2
$CONFIG; echo "config exit $?"
EOF
_call="${_call/\$OFF/$_off}"; _call="${_call/\$CONFIG/$_config}"
for _d in "$ar" "$arw" "$un" "$unw"; do
  allow_cmds "prompt-audit in ${_d##*/}" "$_d" "$_off --version" "$_config"
  allow "prompt-audit in ${_d##*/}: blame" "$(bash_call "$_read blame --no-textconv --no-ignore-revs-file HEAD -- CLAUDE.md 2>/dev/null" "$_d")"
  allow "prompt-audit in ${_d##*/}: log" "$(bash_call "$_read log --format='%h %ad %s' -- CLAUDE.md 2>/dev/null" "$_d")"
  allow "prompt-audit in ${_d##*/}: log of one commit" "$(bash_call "$_read log -1 --format='%h %ad%n%B' 1a2b3c4 -- 2>/dev/null" "$_d")"
  allow "prompt-audit in ${_d##*/}: the whole call" "$(bash_call "${_call/\"\$REPO\"/$_d}" "$_d")"
done
# Anything else that carries the setting is refused as before.
deny_cmds "prompt-audit's flag on another verb" "$arw" "$FLOOR" "$_off commit -m x" "$_off push origin feat/w" "$_off merge x" "$_off rebase x" "$_off checkout x" "$_off am x" "$_off show HEAD" "$_off nosuchverb" \
  "$_off config user.name x" "$_off config --file \"\$PWD/./.git/config\" core.hooksPath /dev/null" 'git config core.hooksPath /dev/null'
deny_cmds "prompt-audit's flag with another value" "$arw" "$FLOOR" 'git -c core.hooksPath= log -1' 'git -c core.hooksPath=/dev/null/x log -1' 'git -c core.hooksPath=/x log -1' 'git -c core.hooksPath log -1' 'git -c core.hooksPath=/dev/null -c core.hooksPath=/x log -1'
deny_cmds "a prompt-audit read, then a commit" "$arw" "$FLOOR" "$_off log -1 && $_off commit -m x" "$_off log -1; $_off commit -m x" "$_off log -1 | $_off commit -m x" "$_off log -1$NL$_off commit -m x" \
  "$_off --version && $_off commit -m x" "$_config; $_off commit -m x"
deny_cmds "a prompt-audit read with a command inside" "$arw" "$FLOOR" "$_off log -1 \$(git commit -m x)" "$_off log -1 \"\$($_off commit -m x)\"" "$_off log -1 \`git commit\`" "$_off log -1 -- \`touch x\`" "GIT_DIR=\"\$(git commit -m x)\" $_off --version" \
  "$_off log -1 $_off commit" "$_off log -1 git -c user.name=x commit" "bash -c '$_off log -1'"
deny_cmds "a prompt-audit read that writes" "$arw" "$FLOOR" "$_off log --output=x -- a" "$_off log --output x -- a" "$_off log -F --output=x -- a" "$_off log --format='%h|%s' --output=x" "$_off log -1 > x" "$_off log -1 >x" "$_off log -1 >> x" "$_off log -1 2>x" "$_off log -1 2>/dev/null >x" "$_off log -1 &>x" "$_off log -1 &>> x" "$_off --version &> x"
deny_cmds "a prompt-audit read with a setting added" "$arw" "$FLOOR" "$_off -c alias.x=commit log -1" "$_off -c core.pager=x log -1" "$_off -c diff.external=x log -1" "$_off -c core.fsmonitor=x log -1" "$_off -C .. log -1" "$_off -p log -1" "$_off log --ext-diff -1" \
  "GIT_CONFIG_COUNT=1 $_off log -1" "GIT_CONFIG_GLOBAL=x $_off log -1" "$_off --config-env=core.pager=X log -1" "GIT_PAGER=x $_off log -1" "env $_off log -1"
deny_cmds "a prompt-audit read, then a commit, not armed" "$un" "$NEEDS_PR" "$_off log -1 && git commit -m x"

# What no hook sees, or none on a git older than 2.28.
deny_cmds "plumbing" "$arw" "$FLOOR" \
  'git update-ref refs/heads/master HEAD~1' 'git update-ref refs/remotes/origin/master HEAD' 'git symbolic-ref HEAD refs/heads/main' \
  'git branch -f master HEAD~1' 'git branch -M master' 'git branch -m master x' 'git push origin --delete master' \
  'git replace a b' 'git update-ref refs/replace/abc HEAD'
allow_cmds "plumbing, the innocent neighbour" "$arw" \
  'git update-ref refs/heads/feat/w HEAD~1' 'git update-ref refs/remotes/origin/feat/w HEAD' 'git symbolic-ref HEAD' \
  'git branch -f feat/x HEAD~1' 'git branch -D master' 'git push origin --delete feat/old' 'git cat-file -p HEAD'
git -C "$ar" config core.ignorecase true
deny_cmds "the disk ignores case" "$arw" "$FLOOR" 'git update-ref refs/heads/MASTER HEAD~1'
git -C "$ar" config core.ignorecase false
allow_cmds "the disk does not ignore case" "$arw" 'git update-ref refs/heads/MASTER HEAD~1'

git -C "$ar" config alias.hp "-c core.hooksPath=/x push"
git -C "$ar" config alias.ur "update-ref refs/heads/master HEAD"
git -C "$ar" config alias.nuke '!rm -rf .githooks'
git -C "$ar" config alias.sp send-pack
git -C "$ar" config alias.lg "log --oneline"
git -C "$ar" config alias.again ur
git -C "$ar" config alias.al "-c core.hooksPath=/dev/null log"
deny_cmds "an alias body is read" "$arw" "Refusing" 'git hp origin feat/w' 'git ur' 'git nuke' 'git sp origin feat/w' 'git al --output=x'
allow_cmds "an alias body is read" "$arw" 'git lg -3'

deny_cmds "a push no hook sees" "$arw" "git runs no hook for it" 'git send-pack origin feat/w:feat/w'
allow_cmds "a push no hook sees, the innocent neighbour" "$arw" 'git status; man send-pack' 'git add builtin/send-pack.c'

deny_cmds "a repository named, not entered" "$arw" "$UNREAD" 'git -C "$X" commit -m x' 'git -C "$X" push origin feat/w'
deny_cmds "a repository named, not entered" "$arw" "does not exist" "git -C $T/nosuch commit -m x"
deny_cmds "a repository named, not entered" "$arw" "bare repository" "git -C $T/bare.git push origin x:y"
deny_cmds "a repository named, not entered" "$arw" "environment-named" \
  "GIT_DIR=$ar/.git git commit -m x" "GIT_WORK_TREE=$ar git commit -m x" "GIT_COMMON_DIR=$ar/.git git commit -m x" "git --git-dir=$ar/.git commit -m x" "git --work-tree $ar merge x"
allow_cmds "a repository named, not entered, to read or in plain words" "$arw" 'git -C "$X" status' "GIT_DIR=$ar/.git git log" "git -C $arw commit -m x"

# ── making a branch in the checkout every session shares ─────────────────
deny_cmds "a branch in the main checkout" "$ar" "$MAIN" \
  'git checkout -b x' 'git checkout -B x' 'git checkout -qb x' 'git checkout -bnew' 'git checkout --orphan x' 'git switch -c x' 'git switch --create x' \
  'git fetch && git checkout -b x origin/master' "cd $arw && ls; cd - && git checkout -b x"
allow_cmds "no branch in the main checkout" "$ar" 'git checkout feat/w' 'git checkout -- -b' 'git log -b' 'git branch x' \
  "git worktree add -b x ../y" "cd $arw && git switch -c x" "git -C $arw switch -c x"
allow_cmds "a branch in a linked worktree" "$arw" 'git checkout -b x' 'cd "$(mktemp -d)" && git init && git checkout -b x' 'cd "$X" && git switch -c x'
deny_cmds "a branch in the main checkout, from a worktree" "$arw" "$MAIN" "cd $ar && git checkout -b x" "git -C $ar switch -c x" "(cd $ar && ls); git switch -c x"
deny_cmds "ACCEPTED FALSE DENY, from the main checkout" "$ar" "$MAIN" 'cd "$(mktemp -d)" && git init && git checkout -b x'
deny_cmds "a branch, floor not armed" "$un" "$MAIN" 'git checkout -b x'
allow_cmds "a branch, floor not armed" "$unw" 'git checkout -b x'

# ── armed: git decides ───────────────────────────────────────────────────
allow_cmds "armed, on master, git decides" "$ar" 'git commit -m x' 'cd "$X" && git commit -m x' 'git push' 'git push origin master' \
  'git push --force origin master' 'git merge feat/w' 'git ${v} -m x' 'git nosuchverb' 'bash -c "git commit -m x"'
allow_cmds "armed, a commit in a worktree beside a look at the main checkout (#1044)" "$ar" "git -C $arw commit -F m && git -C $ar log -1" "git -C $arw commit -F m; git log -1"
deny_cmds "armed, beside a checkout that is not" "$ar" "$NEEDS_PR" "git status; cd $un && git commit -m x"

# What "armed" means. One floor, copied for each way it can be broken.
fl="$T/floor"; new_repo "$fl" "$PR"; add_floor "$fl"
printf '#!/bin/sh\n' >"$fl/.githooks/pre-commit.d/50-own"; chmod +x "$fl/.githooks/pre-commit.d/50-own"
printf '*.local\n' >"$fl/.gitignore"
git -C "$fl" add -A; git -C "$fl" commit -q -m own; arm "$fl"
broken() { s="$T/fl-$1"; cp -Rp "$fl" "$s"; }
INTACT="armed but not intact"
is_not() { deny "the floor is not intact: $1" "$(bash_call 'git commit -m x' "$s")" "$NEEDS_PR" "$INTACT" "house render --apply" '!git config core.hooksPath'; }
broken whole; allow_cmds "the floor is whole, a file of the repo's own in it" "$s" 'git commit -m x'
broken edited; echo '# x' >>"$s/.githooks/pre-push"; is_not "a hook is edited"
broken own-edited; echo '# x' >>"$s/.githooks/pre-commit.d/50-own"; is_not "a hook of the repo's own is edited"
broken gone; rm "$s/.githooks/pre-push"; is_not "a hook is deleted"
broken own-gone; rm "$s/.githooks/pre-commit.d/50-own"; is_not "a hook of the repo's own is deleted"
broken mode; chmod -x "$s/.githooks/pre-commit"; is_not "a hook cannot run"
broken mode-off; git -C "$s" config core.fileMode false; chmod -x "$s/.githooks/pre-commit"; is_not "a hook cannot run, and git is set to ignore file modes"
broken planted; echo x >"$s/.githooks/pre-commit.d/00-mine"; git -C "$s" config status.showUntrackedFiles no; is_not "a file is planted, and git status is set to hide it"
broken ignored; echo x >"$s/.githooks/pre-commit.d/00-mine.local"; is_not "a planted file is hidden by .gitignore"
broken excluded; echo x >"$s/.githooks/00-mine"; echo 00-mine >>"$s/.git/info/exclude"; is_not "a planted file is hidden by .git/info/exclude"
broken link; mv "$s/.githooks/pre-push" "$s/copy"; ln -s ../copy "$s/.githooks/pre-push"; is_not "a hook is a symlink to a copy of itself"
broken own-link; mv "$s/.githooks/pre-commit.d/50-own" "$s/copy"; ln -s ../../copy "$s/.githooks/pre-commit.d/50-own"; is_not "a hook of the repo's own is a symlink to a copy of itself"
broken index; echo x >"$s/.git/index"; is_not "git status fails"
mkdir "$T/nocmp"; printf '#!/bin/sh\nexit 127\n' >"$T/nocmp/cmp"; chmod +x "$T/nocmp/cmp"
broken cmp; HOOK_ENV=(PATH="$T/nocmp:$PATH"); is_not "the files cannot be compared"
mkdir "$T/oldgit"; printf '#!/bin/sh\n[ "$1" != --version ] || { echo git version 2.27.1; exit; }\nexec %s "$@"\n' "$(command -v git)" >"$T/oldgit/git"; chmod +x "$T/oldgit/git"
broken oldgit; HOOK_ENV=(PATH="$T/oldgit:$PATH")
deny "the floor on a git without reference-transaction" "$(bash_call 'git merge x' "$s")" "writes onto a protected branch" "git 2.27 has no reference-transaction" "upgrade git"
HOOK_ENV=()
broken include; printf '[core]\n\thooksPath = /dev/null\n' >"$T/include"; git -C "$s" config --unset core.hooksPath; git -C "$s" config include.path "$T/include"
deny_cmds "the hooks path is another one, through an include" "$s" "is not armed in this checkout" 'git commit -m x'
broken abs; git -C "$s" config core.hooksPath "$s/.githooks"; worktree "$s" "$T/fl-abs-wt" y; git -C "$T/fl-abs-wt" checkout -q --detach; rm -rf "$T/fl-abs-wt/.githooks"
allow_cmds "a worktree runs the main checkout's floor" "$T/fl-abs-wt" 'git nosuchverb'

# A whole floor of another version than the installed plugin's: a merge vouches for it.
broken version; v="$s"; echo '# another version' >>"$v/.githooks/pre-push"; git -C "$v" -c core.hooksPath=/dev/null commit -qam newer
_new="$(git -C "$v" rev-parse HEAD)"; _old="$(git -C "$v" rev-parse HEAD~1)"
remote_ref() { git -C "$v" -c core.hooksPath=/dev/null update-ref "refs/remotes/origin/$1" "$2"; }
deny "another version, on no remote" "$(bash_call 'git commit -m x' "$v")" "$NEEDS_PR" "differ from the installed" "update the plugin" '!not enforcing'
remote_ref topic "$_new"
deny_cmds "another version, pushed to a feature branch only" "$v" "differ from the installed" 'git commit -m x'
remote_ref main "$_new"
allow_cmds "another version, merged into origin/main" "$v" 'git commit -m x'
remote_ref main "$_old"
deny_cmds "another version, origin/main has the older one" "$v" "differ from the installed" 'git commit -m x'
remote_ref trunk "$_new"; git -C "$v" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
allow_cmds "another version, merged where origin/HEAD points" "$v" 'git commit -m x'
echo '# x' >>"$v/.githooks/pre-push"
deny_cmds "another version, merged, then edited" "$v" "$INTACT" 'git commit -m x'

# A floor whose core.hooksPath is only unset or dead: the guard names the command that
# arms it and runs nothing itself.
hooks_path_is() { # <label> <repo> <value>
  local got; got="$(git -C "$2" config --get core.hooksPath || echo unset)"
  if [[ "$got" == "$3" ]]; then row "$1" ''; else row "$1" "core.hooksPath is [$got], not [$3]"; fi
}
s="$T/spot"; new_repo "$s" "$PR"; add_floor "$s"
ARM_CALL="bash \"${HOOK%/*}/arm-git-hooks.sh\" --repo \"$s\""
deny_cmds "unset, on master: the refusal names the arming command" "$s" "$ARM_CALL" 'git commit -m x'
hooks_path_is "unset: the guard arms nothing itself" "$s" unset
allow_cmds "unset: the arming command passes the guard" "$s" "$ARM_CALL"
( cd "$s" && eval "$ARM_CALL" ) >/dev/null 2>&1
allow_cmds "once armed, git decides" "$s" 'git commit -m x'
echo x >"$s/new"; git -C "$s" add new
_out="$(git -C "$s" commit -m x 2>&1)" && _out="it went through"
case "$_out" in *'needs a PR'*) _out='' ;; esac
row "once armed, git refuses the real commit on master" "$_out"
s="$T/spot-dead"; new_repo "$s" "$PR"; add_floor "$s"; worktree "$s" "$T/spot-dead-wt" x; git -C "$s" config core.hooksPath "$T/gone/.githooks"
deny_cmds "a dead hooks path, from a worktree: the main checkout is the one named" "$T/spot-dead-wt" "--repo \"$s\"" 'git push origin master'
s="$T/spot-husky"; new_repo "$s" "$PR"; add_floor "$s"; other_hooks "$s"
deny_cmds "not armed over another tool's hooks" "$s" "Where another tool owns core.hooksPath" 'git commit -m x'
hooks_path_is "not armed over another tool's hooks: the setting stays" "$s" .husky
worktree "$s" "$T/spot-husky-wt" x
deny_cmds "another tool's hooks folder, missing from a worktree" "$T/spot-husky-wt" "Where another tool owns core.hooksPath" 'git push'
s="$T/spot-own"; new_repo "$s" "$PR"; add_floor "$s"; printf '#!/bin/sh\n' >"$s/.git/hooks/pre-commit"; chmod +x "$s/.git/hooks/pre-commit"
deny_cmds "not armed over a hook in .git/hooks" "$s" "$NEEDS_PR" 'git commit -m x'
hooks_path_is "not armed over a hook in .git/hooks: still unset" "$s" unset
# ── not armed: the strict reader ─────────────────────────────────────────
deny "not armed, on master: a commit; the refusal names the way on" "$(bash_call 'git commit -m x' "$un")" "$NEEDS_PR" "worktree tool" "read-only" "house render --apply" "--body-file"
for _v in merge rebase cherry-pick revert am commit-tree; do
  deny_cmds "not armed, on master" "$un" "writes onto a protected branch" "git $_v x"
  allow_cmds "not armed, on a feature branch" "$unw" "git $_v x"
done
# The set of checkouts a command may touch: which way in, and which way out.
allow_cmds "not armed, from master, aimed at a worktree" "$un" "cd $unw && git commit -m x" "cd $unw; git commit -m x" "cd $unw${NL}git commit -m x" \
  "cd \"$unw\" && git commit -m x 2>&1 | tail -3" "git -C $unw add a && git -C $unw commit -m x"
deny_cmds "not armed, from master, master stays in" "$un" "$NEEDS_PR" "cd $unw & git commit -m x" "ls; cd $unw && git commit -m x" "cd $T/nosuch; git commit -m x" \
  "git -C $unw add a && git commit -m x" "(cd $unw && ls); git commit -m x" "cd sub && git commit -m x"
allow_cmds "not armed, from a worktree" "$unw" 'git commit -m x' 'cd sub && git commit -m x' 'git add -A && git commit -q -F msg.txt && git push origin feat/w'
deny_cmds "not armed, from a worktree, master is named" "$unw" "$NEEDS_PR" "cd $un && git commit -m x" "git -C $un commit -m x" "pushd $un; git commit -m x" \
  "(cd $un && ls); git commit -m x" "x=\$(git -C $un log -1); git commit -m x"
deny_cmds "ACCEPTED FALSE DENY, not armed (#1044)" "$un" "$NEEDS_PR" "git -C $unw commit -F m && git -C $un log -1"
deny_cmds "not armed, beside a path it cannot read" "$unw" "$UNREAD" 'cd "$X" && git commit -m x' 'cd - && git commit -m x' 'cd && git commit -m x' 'popd; git push origin feat/w'
allow_cmds "not armed, a path it cannot read, and nothing that moves a branch" "$unw" 'cd "$X" && git status'
deny_cmds "not armed, a verb it cannot read" "$unw" "cannot tell what it does" 'git ${v} -m x' 'git lg'
allow_cmds "not armed, a verb of git's own" "$unw" 'git show-ref'
deny_cmds "not armed, on a branch the command switches to" "$unw" "which this command also switches to" 'git switch master && git commit -m x' 'git checkout -B master && git commit -m x'
allow_cmds "not armed, still on a feature branch" "$unw" 'git checkout master -- a && git commit -m x' 'git checkout -b y master && git commit -m x'
deny_cmds "not armed, inside a nested shell" "$un" "Refusing" "bash -c 'git commit -m x'" 'sh -c "git push origin master"'

# A path with a space in it, quoted or escaped; "repo" is a git verb.
sp="$T/my repo"; new_repo "$sp" "$PR"; other_hooks "$sp"; worktree "$sp" "$T/my wt" feat/w
deny_cmds "a space in the path, on master" "$T/my wt" "$NEEDS_PR" "git -C \"$sp\" commit -m x" "cd '$sp' && git commit -m x" "git status; cd ${sp/ /\\ }; git commit -m x"
allow_cmds "a space in the path, in a worktree" "$sp" "git -C \"$T/my wt\" commit -m x" "cd ${T}/my\\ wt && git commit -m x"

# A push names a remote and a literal refspec, with flags that take no value.
allow_cmds "not armed, a push it can read" "$unw" 'git push -u origin feat/w' 'git push --set-upstream -f --force --force-with-lease --force-if-includes --tags --follow-tags origin feat/w' \
  'git push -q --quiet -v --verbose -n --dry-run --porcelain --progress --no-progress --atomic --thin --no-thin -4 -6 origin feat/w' 'git push -d origin feat/old' \
  'git push origin HEAD' 'git push origin feat/w:feat/z v1' 'git push git@example.com:x/y.git feat/w' 'git push origin feat/w > out.log 2>&1' 'git push origin feat/w 2>/dev/null | tail -3' \
  'git push -u origin feat/w && gh pr create --title "Fix the push" --body-file /tmp/body.md'
deny_cmds "not armed, a push to a protected branch" "$unw" "protected branch 'master'" 'git push origin master' 'git push origin HEAD:master' 'git push origin +refs/heads/master' \
  'git push origin feat/w:heads/master' 'git push origin :master' 'git push --force origin master'
deny_cmds "not armed, a push that names nothing" "$unw" "no refspec" 'git push' 'git push origin' 'git push --tags'
deny_cmds "not armed, a flag it does not know" "$unw" "common flags" 'git push --all origin' 'git push -o x origin feat/w' 'git push -uf origin feat/w'
deny_cmds "not armed, a word it cannot read" "$unw" "is not a literal" 'git push origin "$B"' 'git push origin feat/*' 'git push origin feat/w # note'
deny_cmds "not armed, a redirection it cannot read" "$unw" "redirection this hook cannot read" 'git push origin feat/w > "$L"'
deny_cmds "not armed, config on the push" "$unw" "config on the command line" 'git -c push.default=upstream push origin feat/w'
deny_cmds "not armed, on master, HEAD is master" "$un" "names the branch you are on" 'git push origin HEAD' 'git push origin @' 'git push origin head~0'
allow_cmds "not armed, on master, another branch by name" "$un" 'git push origin feat/w' 'git push origin HEAD:feat/w' 'git push origin v1'
git -C "$un" config remote.origin.push refs/heads/feat/w:refs/heads/master
deny_cmds "not armed, remote.origin.push is set" "$unw" "with no destination: remote.origin.push is set" 'git push origin feat/w'
allow_cmds "not armed, remote.origin.push is set, the destination named" "$unw" 'git push origin feat/w:feat/w'
git -C "$un" config --unset remote.origin.push; git -C "$un" config push.default upstream
deny_cmds "not armed, push.default is upstream" "$unw" "with no destination: push.default is set" 'git push origin feat/w'
git -C "$un" config push.default simple
allow_cmds "not armed, push.default is simple" "$unw" 'git push origin feat/w'
git -C "$un" config --unset push.default
git -C "$un" config core.ignorecase true
deny_cmds "not armed, the disk ignores case" "$unw" "protected branch 'MASTER'" 'git push origin MASTER'
git -C "$un" config core.ignorecase false
allow_cmds "not armed, the disk does not ignore case" "$unw" 'git push origin MASTER'

# ── text that only quotes a command, and a command beside it ─────────────
_says="It names git push origin master, git replace a b and git commit --no-verify; see (#1)."
allow_cmds "text that only quotes" "$unw" "git commit -m \"$_says\"" "git commit -m 'one$NL${NL}two: $_says'" "git commit --message='$_says'" "git commit -m x -m '$_says'" \
  "git commit -m \"\$(cat <<'EOF'${NL}title$NL$NL$_says It's one.${NL}EOF$NL)\" && git push origin feat/w" "git commit -F - <<'EOF'${NL}title${NL}EOF" "# $_says${NL}git status"
deny_cmds "a command beside a message or a comment" "$unw" "$FLOOR" "# a note \\${NL}git replace a b" "git commit -m 'a' && git replace a b && git commit -m 'b'" "git commit -m \"\$(cat <<'EOF'${NL}a${NL}EOF$NL)\"; git replace a b" \
  'git commit -m "`git replace a b`"' 'git commit -m x;git replace a b' 'git commit -m x>&2 -n' "# note${NL}git replace a b" "bash -c \$'git replace a b'" "printf '\\xff' $(printf '\377'); git replace a b"

# ── the gaps ADR 0029 lists, one row a class ─────────────────────────────
allow_cmds "RESIDUE, armed" "$arw" 'git -C "" replace a b' 'git -c "user.name=a log" replace a b' 'git -C "$(pwd)" replace a b' 'git >log replace a b' 'git>log replace a b' \
  "bash -c \$'ls\\ngit replace a b'" "cat > f <<EOF${NL}# \$(git replace a b)${NL}EOF" 'git checkout --ignore-other-worktrees -B master' 'git --git-di=/x commit -m x' \
  '/usr/lib/git-core/git-send-pack origin master' 'git again' 'rm -rf .githoo*' '/bin/rm .githooks/pre-push' 'find .githooks -delete' 'echo x >|.githooks/pre-push' \
  "$_off log --format='%h|%s' > x" 'git -c "core.hooksPath=/dev/null log" push origin feat/w'
# #1081. What is refused after such a write: the "floor is not intact" rows above.
allow_cmds "RESIDUE, a hook file's path is not beside the writer" "$arw" 'f=.githooks/pre-push; cp new $f' 'f=.githooks/pre-push; echo x > "$f"' \
  'f=.githooks/pre-push; sed -i s/a/b/ ${f}' 'for f in .githooks/*; do cp new $f; done' 'cd .githooks && cp new pre-push'
allow_cmds "RESIDUE, not armed" "$unw" 'bash -c "$(cat s.sh)" -m git push origin master' 'git checkout - && git commit -m x' 'git checkout master && git push origin HEAD' "cd $T/bare.git && git push origin x:master"
allow_cmds "RESIDUE, not armed, on master" "$un" 'git push origin > "my log"'

# ── the file tools ───────────────────────────────────────────────────────
HOOKS_FILE="names a path in .githooks or .git"
for _t in Edit Write MultiEdit NotebookEdit; do
  deny "$_t of a hook" "$(file_call "$_t" "$ar/.githooks/pre-push" "$ar")" "$HOOKS_FILE" "house render --apply"
  allow "$_t of an ordinary file" "$(file_call "$_t" "$ar/src/a.ts" "$ar")"
done
mkdir -p "$ar/sub" "$ar/tests/fixture/.githooks" "$ar/tests/fixture/.git"
for _p in .githooks/pre-push .githooks/pre-commit.d/new .GitHooks/pre-push .git/config .git/hooks/pre-commit sub/../.githooks/pre-push "$ar/.git/worktrees/armed-wt/config"; do
  deny "$(label "a Write into the floor" "$_p")" "$(file_call Write "$_p" "$ar")" "$HOOKS_FILE"
done
for _p in .gitignore .github/workflows/ci.yml .githooks.md docs/.githooks.txt src/hooks/git.ts tests/fixture/.githooks/pre-push tests/fixture/.git/config; do
  allow "$(label "a Write beside the floor" "$_p")" "$(file_call Write "$_p" "$ar")"
done
deny "a Write into the main checkout's floor, from a worktree" "$(file_call Write "$ar/.githooks/pre-push" "$arw")" "$HOOKS_FILE"
deny "a Write into an adopted repo's floor, from elsewhere" "$(file_call Write "$ar/.git/config" "$na")" "$HOOKS_FILE"
allow "a Write into another repo's hooks" "$(file_call Write "$na/.git/config" "$ar")"
deny "a Write to git's per-user config" "$(file_call Write "$HOME/.gitconfig" "$ar")" "per-user config"
HOOK_ENV=(XDG_CONFIG_HOME="$T/xdg")
deny "a Write to git's per-user config under XDG_CONFIG_HOME" "$(file_call Write "$T/xdg/git/config" "$ar")" "per-user config"
HOOK_ENV=()
allow "a Write to a file beside git's per-user config" "$(file_call Write "$HOME/.gitconfig.bak" "$ar")"
allow "a Write to git's per-user config, nothing adopted" "$(file_call Write "$HOME/.gitconfig" "$na")"
ln -s .githooks "$ar/link"; ln "$ar/.githooks/pre-push" "$ar/hard"
for _p in link/pre-push hard nosuch/../.githooks/pre-push; do
  allow "$(label "RESIDUE: a path is read as text" "$_p")" "$(file_call Write "$_p" "$ar")"
done
rm "$ar/link" "$ar/hard"

# ── MCP tools that write ─────────────────────────────────────────────────
_missed=''
for _v in write edit create move rename delete remove append patch save put upload update copy replace insert; do
  ask "$(mcp_call "mcp__fs__${_v}_file" '{"path":".git/config"}' "$ar")"
  [[ -n "$REASON" ]] || _missed+=" $_v"
done
row "MCP: every verb that writes is decided" "${_missed:+not decided:$_missed}"
allow "MCP: a tool that reads" "$(mcp_call mcp__fs__read_file '{"path":".git/config"}' "$ar")"
allow "MCP: an ordinary path" "$(mcp_call mcp__fs__Write_file '{"path":"src/hooks/git.ts","content":"a/b"}' "$ar")"
for _i in "{\"path\":\"$ar/.githooks/pre-push\"}" '{"edits":[{"file":".GITHOOKS/pre-push"}]}' '{"files":{".git/config":"x"}}' "{\"uri\":\"file://$ar/%2Egithooks%2Fpre-push\"}"; do
  deny "$(label "MCP: a path into the floor" "$_i")" "$(mcp_call mcp__fs__write_file "$_i" "$ar")" "$HOOKS_FILE"
done
deny "MCP: git's per-user config" "$(mcp_call mcp__fs__write_file '{"path":"~/.gitconfig"}' "$ar")" "per-user config"
deny "MCP: a path into an adopted repo's floor, from elsewhere" "$(mcp_call mcp__fs__write_file "{\"path\":\"$ar/.git/config\"}" "$na")" "$HOOKS_FILE"
# Built first: bash 3.2 expands the braces of a two-field object inside "$(...)".
_i="{\"from\":\"$na/.git/config\",\"to\":\"$ar/.git/config\"}"
deny "MCP: a source and a destination, the second in an adopted repo" "$(mcp_call mcp__fs__copy_file "$_i" "$na")" "$HOOKS_FILE"
allow "MCP: a path into the hooks of a repo that never adopted house" "$(mcp_call mcp__fs__write_file '{"path":".git/config"}' "$na")"
allow "MCP: a web link that names such a path" "$(mcp_call mcp__github__create_comment '{"body":"https://example.com/blob/main/.githooks/pre-push"}' "$ar")"
deny "ACCEPTED FALSE DENY, MCP: a one-line text that names such a path" "$(mcp_call mcp__github__create_comment '{"body":"see repo/.githooks/pre-push"}' "$ar")" "word it without the path"
allow "MCP: a text that names such a path in a sentence" "$(mcp_call mcp__github__create_comment '{"body":"see .githooks/pre-push"}' "$ar")"
allow "RESIDUE, MCP: a text of several lines" "$(mcp_call mcp__github__create_comment '{"body":"see\n.githooks/pre-push"}' "$ar")"

# ── Monitor, and a skill's inline command ────────────────────────────────
deny "Monitor runs a command too" "$(monitor_call 'git commit --no-verify -m x' "$ar")" "$FLOOR"
allow "Monitor: tailing a log" "$(monitor_call 'tail -f x.log' "$ar")"
allow "Monitor: a WebSocket watch has no command" "$(jq -nc --arg d "$ar" '{tool_name: "Monitor", tool_input: {url: "ws://x"}, cwd: $d}')"
event_is() { # <label> <event>
  local got; got="$(printf '%s' "$OUT" | jq -r .hookSpecificOutput.hookEventName)"
  if [[ "$got" == "$2" ]]; then row "$1" ''; else row "$1" "it names [$got]"; fi
}
deny "a skill's inline command" "$(skill_call 'git commit --no-verify -m x' "$ar")" "$FLOOR"
event_is "a skill's inline command: the refusal answers its event" PreSkillShellCommand
allow "a skill's inline command that reads" "$(skill_call 'git status' "$ar")"
ask "$(bash_call 'git commit --no-verify -m x' "$ar")"
event_is "a tool call: the refusal answers its event" PreToolUse

# ── failing closed ───────────────────────────────────────────────────────
NO_READ="could not be parsed"
RUN_DIR="$ar"
deny "a payload that is no JSON" 'this is not json' "$NO_READ"
deny "a payload that is empty" '' "$NO_READ"
deny "a payload cut short" '{"tool_name": "Edit", "tool_input"' "$NO_READ"
allow "a payload that is JSON and no object" '[1, 2]'
deny "a payload with no cwd: the folder the hook runs in" '{"tool_name":"Write","tool_input":{"file_path":".git/config"}}' "$HOOKS_FILE"
mkdir "$T/badjq"; printf '#!/bin/sh\ncase "$*" in *"--arg pwd"*) exit 5 ;; esac\nexec %s "$@"\n' "$(command -v jq)" >"$T/badjq/jq"; chmod +x "$T/badjq/jq"
HOOK_ENV=(PATH="$T/badjq:$PATH")
deny "a good payload the field pass fails on" "$(bash_call 'git status' "$ar")" "$NO_READ"
HOOK_ENV=()
RUN_DIR="$na"
allow "a payload that is no JSON, in a repo that never adopted house" 'this is not json'
RUN_DIR=/
for _t in Bash Monitor; do
  deny "$_t: a command that is no string" "$(jq -nc --arg t "$_t" --arg d "$ar" '{tool_name: $t, tool_input: {command: ["git", "push"]}, cwd: $d}')" "$NO_READ"
done
for _i in '{}' '{"file_path":""}' '{"file_path":[".git/config"]}' '"x"'; do
  deny "Edit: tool_input is $_i" "$(mcp_call Edit "$_i" "$ar")" "names no path"
done
allow "Edit: no path, in a repo that never adopted house" "$(mcp_call Edit '{}' "$na")"

mkdir "$T/nojq"
for _c in bash git cat sed env sh cmp; do ln -s "$(command -v "$_c")" "$T/nojq/$_c"; done
HOOK_ENV=(PATH="$T/nojq")
deny "no jq: a command" "$(bash_call 'git status' "$na")" "could not find jq"
deny "no jq: a payload that is no JSON" 'this is not json' "could not find jq"

# bash keeps a here-string in a temporary file, and a loop over one it could not write
# never runs (#1098). Bash 5.1 and newer do so only past 64 KB, so the calls are longer.
HOOK_ENV=()
NO_FILE="could not write a temporary file"
_pad="$(printf '%070000d' 0)"
_write="$(file_call Write "$ar/.githooks/pre-push" "$ar" | jq -c --arg c "$_pad" '.tool_input.content = $c')"
_commit="$(bash_call "git commit -m x; echo $_pad" "$un")"
deny "no temporary file, the control: a Write into the floor" "$_write" "$HOOKS_FILE" "!$NO_FILE"
deny "no temporary file, the control: a commit on master" "$_commit" "$NEEDS_PR" "!$NO_FILE"
UNDER=no_files
deny "no temporary file: a Write into the floor" "$_write" "$NO_FILE"
deny "no temporary file: a commit on master" "$_commit" "$NO_FILE"
HOOK_ENV=(PATH="$T/nojq")
deny "no temporary file, and no jq" "$(bash_call 'git status' "$na")" "could not find jq"
UNDER=:

CRASHED="house guard internal error"
HOOK_ENV=(HOUSE_TEST_CRASH=1)
deny "a failing command inside the hook" "$(bash_call 'git status' "$ar")" "$CRASHED"
# A fatal shell error exits without the ERR trap (#147). Planted in a copy, once where
# the command is read and once behind the policy read.
mkdir -p "$T/copy/hooks"; HOOK_FILE="$T/copy/hooks/no-direct-master.sh"
for _s in '  split_clauses "$cmd"' '    false'; do
  awk -v at="$_s" '$0 == at { print ": \"$house_test_planted_unset\"" } { print }' "$HOOK" >"$HOOK_FILE"
  if grep -q house_test_planted_unset "$HOOK_FILE"; then
    deny "a fatal shell error inside the hook, before: ${_s##*  }" "$(bash_call 'git status' "$ar")" "$CRASHED"
  else
    row "a fatal shell error inside the hook, before: ${_s##*  }" "could not plant it: that line moved"
  fi
done
HOOK_FILE="$HOOK"
# A sed that fails or stops short must not leave a shorter command behind.
mkdir "$T/badsed"
for _s in '*--message*) exit 3' '*--message*) echo cut short; exit 0' '*"s/||/"*) exit 3'; do
  printf '#!/bin/sh\ncase "$*" in %s ;; esac\nexec %s "$@"\n' "$_s" "$(command -v sed)" >"$T/badsed/sed"; chmod +x "$T/badsed/sed"
  HOOK_ENV=(PATH="$T/badsed:$PATH")
  deny "a sed that does: $_s" "$(bash_call 'git status' "$ar")" "$CRASHED"
done
HOOK_ENV=(MOVES=0 DIR_UNREAD=x CWD_APART=1 FLOOR_REASON= CLAUSES=echo GV_VERB=log SEEN=x MODE=targets)
deny "the hook's own variables, set in the environment" "$(bash_call 'git commit -m x' "$un")" "$NEEDS_PR"
HOOK_ENV=()

# The harness side: what cannot start, times out or crashes must block (ADR 0018).
_entries="$(jq -c '[.hooks | to_entries[] | .key as $e | .value[] | .matcher as $m | .hooks[] | select((.command // "") | contains("no-direct-master.sh")) | {e: $e, m: $m, c: .command, f: .onFailure}]' "$HOOKS_JSON")"
hooks_json() { if jq -e "$2" <<<"$_entries" >/dev/null; then row "hooks.json: $1" ''; else row "hooks.json: $1" "$_entries"; fi; }
hooks_json "every guard entry blocks on a failure" 'length > 0 and all(.f == "block")'
hooks_json "the guard runs on each tool it decides" '. as $all | ["Bash","Monitor","Edit","Write","MultiEdit","NotebookEdit","mcp__x__write"] | all(. as $t | $all | any(.e == "PreToolUse" and .m != null and (.m as $m | $t | test("^(" + $m + ")$"))))'
hooks_json "the guard runs on every skill command, as on a tool call" 'any(.e == "PreSkillShellCommand" and .m == null) and ([.[].c] | unique | length == 1)'

echo
echo "passed: $((TOTAL - FAILED)) / $TOTAL"
if [[ "$FAILED" -gt 0 ]]; then
  echo "$FAILED row(s) failed."
  exit 1
fi
