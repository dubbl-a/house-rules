#!/usr/bin/env bash
# house: arm the vendored git-hook floor (ADR 0013).
#
# git runs `.githooks/` only when `core.hooksPath` points there, and that lives in
# .git/config, which no clone, render or PR can carry. Three callers share this one
# script, so arming and the report cannot disagree: `house render --apply` (--repo
# <root>), the SessionStart hook (the repo is the payload's `cwd` on stdin), and
# `house doctor` (--probe --json).
#
# Arms any repo with a readable house.json and the github module on, whatever the
# branch policy: under `direct` the guard stands down and the other hooks, the
# secrets scan included, still run (ADR 0027).
#
# Contract: never exits non-zero, never overwrites somebody else's hooksPath, and
# never arms a repo whose .git/hooks holds a hook that would silence. SessionStart
# stdout goes into the session's context, so this prints at most one short line, and
# only when it changed something or something is wrong.
#
# bash 3.2 compatible (macOS /bin/bash): no associative arrays, no mapfile.

set -u
# As house-lib.sh does: with it set, an unfetched tree reads as no house.json (#916).
unset GIT_NO_LAZY_FETCH

SELF_DIR=$(cd "$(dirname "$0")" 2>/dev/null && pwd -P)
PLUGIN_ROOT=$(cd "$SELF_DIR/.." 2>/dev/null && pwd -P)

REPO_ARG=""
PROBE=0
JSON=0

while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO_ARG="${2:-}"; shift 2 ;;
    --repo=*) REPO_ARG="${1#--repo=}"; shift ;;
    --probe) PROBE=1; shift ;;
    --json) JSON=1; shift ;;
    *) shift ;;
  esac
done

# Every hook name git 2.23 through 2.54 knows.
HOOK_NAMES="applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit \
prepare-commit-msg commit-msg post-commit pre-rebase post-checkout post-merge \
pre-push pre-receive update proc-receive post-receive post-update \
reference-transaction push-to-checkout pre-auto-gc post-rewrite sendemail-validate \
fsmonitor-watchman p4-changelist p4-prepare-changelist p4-post-changelist \
p4-pre-submit post-index-change"

# The seven files that are the floor. The same list stands in `GUARD_FLOOR_FILES` in
# plugins/house/payload/check.mjs and in plugins/house/modules/github/module.json;
# tests/check/guard.test.mjs asserts that the three agree.
FLOOR_FILES="pre-commit pre-push reference-transaction house-lib.sh \
pre-commit.d/10-house-branch pre-push.d/10-house-branch \
reference-transaction.d/10-house-branch"

# A path or a config value can hold a control character, which JSON forbids raw. The
# loop runs only when one survived the substitutions.
json_escape() {
  local s="$1" out rest ch
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  s=${s//$'\n'/\\n}
  s=${s//$'\r'/\\r}
  s=${s//$'\t'/\\t}
  s=${s//$'\b'/\\b}
  s=${s//$'\f'/\\f}
  case "$s" in
    *[[:cntrl:]]*)
      out=""
      rest="$s"
      while [ -n "$rest" ]; do
        ch="${rest%"${rest#?}"}"
        rest="${rest#?}"
        case "$ch" in
          [[:cntrl:]]) out="$out$(printf '\\u%04x' "'$ch")" ;;
          *) out="$out$ch" ;;
        esac
      done
      s="$out"
      ;;
  esac
  printf '%s' "$s"
}

json_array() {
  local out="" item
  for item in "$@"; do
    if [ -n "$out" ]; then out="$out, "; fi
    out="$out\"$(json_escape "$item")\""
  done
  printf '[%s]' "$out"
}

json_string_or_null() {
  if [ -z "$1" ]; then printf 'null'; else printf '"%s"' "$(json_escape "$1")"; fi
}

json_bool() { if [ "$1" = "1" ]; then printf 'true'; else printf 'false'; fi; }

# An existing directory with its symlinks resolved; any other path made absolute
# against $2, so two spellings compare equal.
normalize_dir() {
  local p="$1" base="$2"
  case "$p" in
    /*) ;;
    *) p="$base/$p" ;;
  esac
  if [ -d "$p" ]; then
    (cd "$p" 2>/dev/null && pwd -P) || printf '%s\n' "$p"
  else
    printf '%s\n' "$p"
  fi
}

git_version_number() {
  git --version 2>/dev/null | sed -n 's/^git version \([0-9][0-9.]*\).*/\1/p' | head -1
}

# Older git never calls reference-transaction.
version_ge_2_28() {
  local v="$1" major minor rest
  [ -n "$v" ] || return 1
  major="${v%%.*}"
  rest="${v#*.}"
  minor="${rest%%.*}"
  case "$major" in ''|*[!0-9]*) return 1 ;; esac
  case "$minor" in ''|*[!0-9]*) return 1 ;; esac
  [ "$major" -gt 2 ] && return 0
  [ "$major" -eq 2 ] && [ "$minor" -ge 28 ] && return 0
  return 1
}

# Prints the house.json the hooks read, so that arming and the hooks agree: HEAD's,
# else the working tree's (a repo with no commit yet). Returns 1 when there is none,
# and 2 when HEAD's cannot be read, where the working tree does not stand in for it.
read_manifest() {
  local found=0
  git -C "$1" --no-replace-objects cat-file blob HEAD:house.json 2>/dev/null </dev/null && return 0
  # rev-parse exits 1 only when HEAD's commit has no such path; anything else is a
  # manifest a partial clone never fetched.
  if git -C "$1" --no-replace-objects rev-parse --verify --quiet 'HEAD^{commit}' >/dev/null 2>&1 </dev/null; then
    git -C "$1" --no-replace-objects rev-parse --verify --quiet HEAD:house.json >/dev/null 2>&1 </dev/null || found=$?
    [ "$found" -eq 1 ] || return 2
  fi
  [ -f "$1/house.json" ] || return 1
  cat "$1/house.json" 2>/dev/null
}

# jq, else node. With neither, any manifest counts: this script must never block, and
# the hooks themselves refuse what they cannot read.
manifest_is_object() {
  if command -v jq >/dev/null 2>&1; then
    jq -e 'type == "object"' >/dev/null 2>&1
    return $?
  fi
  if command -v node >/dev/null 2>&1; then
    node -e 'try{const j=JSON.parse(require("fs").readFileSync(0,"utf8"));process.exit(j&&typeof j==="object"&&!Array.isArray(j)?0:1);}catch(e){process.exit(1);}' 2>/dev/null
    return $?
  fi
  cat >/dev/null
  return 0
}

# For the report only: arming does not depend on the policy.
read_branch_policy() {
  if command -v jq >/dev/null 2>&1; then
    jq -r 'if type == "object" and (.branchPolicy | type) == "string" then .branchPolicy else empty end' 2>/dev/null
    return 0
  fi
  if command -v node >/dev/null 2>&1; then
    node -e 'try{const j=JSON.parse(require("fs").readFileSync(0,"utf8"));if(j&&typeof j.branchPolicy==="string")process.stdout.write(j.branchPolicy);}catch(e){}' 2>/dev/null
    return 0
  fi
  sed -n 's/.*"branchPolicy"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' 2>/dev/null | head -1 | tr -d '\n'
}

# Prints 1 when the manifest turns the github module, which ships the floor, off.
# With neither jq nor node it reads as on.
read_github_off() {
  if command -v jq >/dev/null 2>&1; then
    jq -r 'if type == "object" and (.modules | type) == "object" and (.modules.github | type) == "object" and .modules.github.enabled == false then "1" else empty end' 2>/dev/null
    return 0
  fi
  if command -v node >/dev/null 2>&1; then
    node -e 'try{const j=JSON.parse(require("fs").readFileSync(0,"utf8"));const g=j&&j.modules&&j.modules.github;if(g&&typeof g==="object"&&g.enabled===false)process.stdout.write("1");}catch(e){}' 2>/dev/null
    return 0
  fi
  cat >/dev/null
}

# Arms each house repo directly under $1, by running this script on it: a cloud
# session with several clones starts in their parent folder (#639). The shell tests
# come before any git call, and 32 children is the most, because the SessionStart hook
# has a 10 second timeout.
arm_children() {
  local dir="${1%/}" child n=0 self found
  self="$SELF_DIR/$(basename "$0")"
  for child in "$dir"/*; do
    [ -L "$child" ] && continue
    [ -d "$child" ] || continue
    [ -e "$child/.git" ] || continue
    found=0
    read_manifest "$child" >/dev/null || found=$?
    [ "$found" -eq 1 ] && continue
    [ "$n" -ge 32 ] && break
    n=$((n + 1))
    bash "$self" --repo "$child" </dev/null
  done
}

# ── resolve the target repo ──────────────────────────────────────────────
#
# Without jq the SessionStart path exits silently: render and doctor still arm.

TARGET="$REPO_ARG"
if [ -z "$TARGET" ]; then
  command -v jq >/dev/null 2>&1 || exit 0
  PAYLOAD=$(cat 2>/dev/null || true)
  TARGET=$(printf '%s' "$PAYLOAD" | jq -r 'if type == "object" and (.cwd | type) == "string" then .cwd else empty end' 2>/dev/null)
  [ -n "$TARGET" ] || exit 0
fi
[ -d "$TARGET" ] || exit 0

GIT_VERSION=$(git_version_number)
REF_TXN_SUPPORTED=0
version_ge_2_28 "$GIT_VERSION" && REF_TXN_SUPPORTED=1

TOPLEVEL=$(git -C "$TARGET" rev-parse --show-toplevel 2>/dev/null)
if [ -z "$TOPLEVEL" ]; then
  # Only the SessionStart path looks below a folder that is no repository.
  if [ -z "$REPO_ARG" ] && [ "$PROBE" = "0" ]; then
    arm_children "$TARGET"
    exit 0
  fi
  if [ "$PROBE" = "1" ] && [ "$JSON" = "1" ]; then
    printf '{"applicable": false, "branchPolicy": null, "githubOff": false, "rendered": false, "missing": [], "linkedWorktree": false, "hooksPath": null, "hooksPathScope": null, "hooksPathDead": false, "armed": false, "foreignHooks": [], "nonExecutable": [], "gitVersion": %s, "referenceTransactionSupported": %s}\n' \
      "$(json_string_or_null "$GIT_VERSION")" "$(json_bool "$REF_TXN_SUPPORTED")"
  fi
  exit 0
fi
TOPLEVEL=$(normalize_dir "$TOPLEVEL" "$TARGET")
FLOOR_DIR="$TOPLEVEL/.githooks"

# ── applicability ────────────────────────────────────────────────────────

APPLICABLE=0
POLICY=""
GITHUB_OFF=""
MANIFEST_RC=0
MANIFEST=$(read_manifest "$TOPLEVEL") || MANIFEST_RC=$?
if [ "$MANIFEST_RC" -eq 2 ]; then
  # Its policy and github switch are unknown: arm, and let the hooks refuse.
  APPLICABLE=1
elif [ "$MANIFEST_RC" -eq 0 ]; then
  if printf '%s\n' "$MANIFEST" | manifest_is_object; then
    APPLICABLE=1
    POLICY=$(printf '%s\n' "$MANIFEST" | read_branch_policy)
    GITHUB_OFF=$(printf '%s\n' "$MANIFEST" | read_github_off)
  fi
fi

# All seven, since every guard fails closed without house-lib.sh.
MISSING=""
for rel in $FLOOR_FILES; do
  [ -f "$FLOOR_DIR/$rel" ] || MISSING="$MISSING $rel"
done
MISSING="${MISSING# }"
RENDERED=0
[ -z "$MISSING" ] && RENDERED=1

# ── current hooksPath and its scope ──────────────────────────────────────
#
# Plain --get, not --local: a global hooksPath governs this repo too.

HOOKS_PATH=$(git -C "$TOPLEVEL" config --get core.hooksPath 2>/dev/null)
HOOKS_PATH_SCOPE=""
if [ -n "$HOOKS_PATH" ]; then
  ORIGIN_LINE=$(git -C "$TOPLEVEL" config --show-origin --get core.hooksPath 2>/dev/null | head -1)
  HOOKS_PATH_SCOPE="${ORIGIN_LINE%%	*}"
  [ "$HOOKS_PATH_SCOPE" = "$ORIGIN_LINE" ] && HOOKS_PATH_SCOPE=""
fi

# ── the main checkout, and whether this one is a linked worktree ─────────
#
# A linked worktree shares config and hooks with the main checkout. So it never writes
# core.hooksPath: a path into the worktree would dangle for every checkout once the
# worktree is removed, and git then runs no hooks and says nothing.

GIT_COMMON_DIR=$(git -C "$TOPLEVEL" rev-parse --git-common-dir 2>/dev/null)
[ -n "$GIT_COMMON_DIR" ] || GIT_COMMON_DIR="$TOPLEVEL/.git"
GIT_COMMON_DIR=$(normalize_dir "$GIT_COMMON_DIR" "$TOPLEVEL")

GIT_DIR_HERE=$(git -C "$TOPLEVEL" rev-parse --absolute-git-dir 2>/dev/null)
[ -n "$GIT_DIR_HERE" ] || GIT_DIR_HERE="$TOPLEVEL/.git"
GIT_DIR_HERE=$(normalize_dir "$GIT_DIR_HERE" "$TOPLEVEL")

LINKED=0
[ "$GIT_DIR_HERE" = "$GIT_COMMON_DIR" ] || LINKED=1

MAIN_TOPLEVEL=""
case "$GIT_COMMON_DIR" in
  */.git)
    cand="${GIT_COMMON_DIR%/.git}"
    [ -d "$cand" ] && MAIN_TOPLEVEL="$cand"
    ;;
esac
MAIN_FLOOR_DIR=""
[ -n "$MAIN_TOPLEVEL" ] && MAIN_FLOOR_DIR="$MAIN_TOPLEVEL/.githooks"

# The main checkout's .githooks counts too: the hooks ask git for the toplevel, so
# they still read this worktree's house.json and branch.
path_is_floor() {
  local value="$1" resolved cand
  [ -n "$value" ] || return 1
  resolved=$(normalize_dir "$value" "$TOPLEVEL")
  for cand in "$FLOOR_DIR" "$MAIN_FLOOR_DIR"; do
    [ -n "$cand" ] || continue
    [ "$resolved" = "$(normalize_dir "$cand" "$TOPLEVEL")" ] && return 0
  done
  return 1
}

ARMED=0
path_is_floor "$HOOKS_PATH" && ARMED=1

# A repo moved after it was armed keeps a hooksPath naming the old .githooks, so git
# runs no hooks. Only a local, absolute value that ends in /.githooks and is gone
# counts as that; anything else is somebody else's and stays.
HOOKS_PATH_DEAD=0
if [ -n "$HOOKS_PATH" ] && [ "$ARMED" != "1" ]; then
  case "$HOOKS_PATH" in
    /*/.githooks|/*/.githooks/)
      if [ ! -d "$HOOKS_PATH" ] \
        && [ "$(git -C "$TOPLEVEL" config --local --get core.hooksPath 2>/dev/null)" = "$HOOKS_PATH" ]; then
        HOOKS_PATH_DEAD=1
      fi
      ;;
  esac
fi

# ── foreign hooks in the repo's own hooks directory ──────────────────────

FOREIGN=""
for name in $HOOK_NAMES; do
  f="$GIT_COMMON_DIR/hooks/$name"
  if [ -f "$f" ] && [ -x "$f" ]; then
    FOREIGN="$FOREIGN $name"
  fi
done
FOREIGN="${FOREIGN# }"

# ── floor files that exist but lost the execute bit ──────────────────────

NON_EXEC=""
for rel in $FLOOR_FILES; do
  f="$FLOOR_DIR/$rel"
  if [ -f "$f" ] && [ ! -x "$f" ]; then
    NON_EXEC="$NON_EXEC $rel"
  fi
done
NON_EXEC="${NON_EXEC# }"

# ── probe mode: report, change nothing ───────────────────────────────────

if [ "$PROBE" = "1" ]; then
  if [ "$JSON" = "1" ]; then
    # shellcheck disable=SC2086 # the lists are space-separated: the split is the point
    printf '{"applicable": %s, "branchPolicy": %s, "githubOff": %s, "rendered": %s, "missing": %s, "linkedWorktree": %s, "hooksPath": %s, "hooksPathScope": %s, "hooksPathDead": %s, "armed": %s, "foreignHooks": %s, "nonExecutable": %s, "gitVersion": %s, "referenceTransactionSupported": %s}\n' \
      "$(json_bool "$APPLICABLE")" \
      "$(json_string_or_null "$POLICY")" \
      "$(json_bool "$GITHUB_OFF")" \
      "$(json_bool "$RENDERED")" \
      "$(json_array $MISSING)" \
      "$(json_bool "$LINKED")" \
      "$(json_string_or_null "$HOOKS_PATH")" \
      "$(json_string_or_null "$HOOKS_PATH_SCOPE")" \
      "$(json_bool "$HOOKS_PATH_DEAD")" \
      "$(json_bool "$ARMED")" \
      "$(json_array $FOREIGN)" \
      "$(json_array $NON_EXEC)" \
      "$(json_string_or_null "$GIT_VERSION")" \
      "$(json_bool "$REF_TXN_SUPPORTED")"
  else
    printf 'applicable=%s rendered=%s armed=%s hooksPath=%s missing=%s\n' \
      "$APPLICABLE" "$RENDERED" "$ARMED" "${HOOKS_PATH:-<unset>}" "${MISSING:-none}"
  fi
  exit 0
fi

# ── arm ──────────────────────────────────────────────────────────────────

[ "$APPLICABLE" = "1" ] || exit 0

# Render would not bring the floor back, so there is nothing to advise.
[ "$GITHUB_OFF" = "1" ] && exit 0

# An unread HEAD does not show that the repo adopted house.
[ "$MANIFEST_RC" -eq 2 ] && [ ! -d "$FLOOR_DIR" ] && exit 0

if [ "$RENDERED" != "1" ]; then
  # The vendored copy runs from scripts/house/, where there is no CLI (ADR 0019).
  RENDER_CMD="house render --apply"
  [ -f "$PLUGIN_ROOT/scripts/house" ] && RENDER_CMD="node $PLUGIN_ROOT/scripts/house render --apply"
  # shellcheck disable=SC2086 # MISSING is space-separated: the split is the point
  printf 'house: git-hook floor not rendered here (missing:%s; run: %s)\n' \
    "$(printf ' %s' $MISSING)" "$RENDER_CMD"
  exit 0
fi

FIXED=""
for rel in $NON_EXEC; do
  if chmod +x "$FLOOR_DIR/$rel" 2>/dev/null; then
    FIXED="$FIXED $rel"
  fi
done
FIXED="${FIXED# }"
FIXED_SUFFIX=""
# shellcheck disable=SC2086 # FIXED is space-separated: the split is the point
[ -n "$FIXED" ] && FIXED_SUFFIX="; restored the execute bit on:$(printf ' %s' $FIXED)"

if [ "$ARMED" = "1" ]; then
  [ -n "$FIXED" ] && printf 'house: restored the execute bit on the git-hook floor:%s\n' "${FIXED_SUFFIX#; restored the execute bit on:}"
  exit 0
fi

DEAD_OLD=""
if [ "$HOOKS_PATH_DEAD" = "1" ]; then
  DEAD_OLD="$HOOKS_PATH"
  HOOKS_PATH=""
fi
DEAD_PREFIX=""
[ -n "$DEAD_OLD" ] && DEAD_PREFIX="core.hooksPath pointed at $DEAD_OLD, which is not a directory (a moved repo?); "

if [ -n "$HOOKS_PATH" ]; then
  # Another tool (husky, lefthook) owns the one hooksPath: say how to chain.
  printf "house: core.hooksPath is %s (%s), git-hook floor NOT armed; chain it: add 'bash %s/pre-commit \"\$@\"' (and pre-push, reference-transaction) to the hooks there, or unset it and re-run%s\n" \
    "$HOOKS_PATH" "${HOOKS_PATH_SCOPE:-unknown scope}" "$FLOOR_DIR" "$FIXED_SUFFIX"
  exit 0
fi

if [ "$LINKED" = "1" ]; then
  printf 'house: %sgit-hook floor NOT armed, and core.hooksPath is shared with the main checkout, so set it there: git config core.hooksPath "%s" (from %s)%s\n' \
    "$DEAD_PREFIX" "${MAIN_FLOOR_DIR:-<main-checkout>/.githooks}" "${MAIN_TOPLEVEL:-the main checkout}" "$FIXED_SUFFIX"
  exit 0
fi

if [ -n "$FOREIGN" ]; then
  printf 'house: git-hook floor NOT armed: %s/hooks already has its own executable hook(s) (%s) and core.hooksPath would silently disable them; move a pre-commit, pre-push or reference-transaction hook into %s/<hook>.d/ and any other to %s/<hook>, then re-run%s\n' \
    "$GIT_COMMON_DIR" "$(printf '%s' "$FOREIGN" | tr ' ' ',' | sed 's/,/, /g')" "$FLOOR_DIR" "$FLOOR_DIR" "$FIXED_SUFFIX"
  exit 0
fi

# Several sessions can run this at once, and git fails, rather than queues, a write
# that finds .git/config locked. So a failed write first asks whether another run has
# armed the floor, and then tries again.
ARM_RESULT=""
ARM_TRY=1
while :; do
  if git -C "$TOPLEVEL" config core.hooksPath "$FLOOR_DIR" 2>/dev/null; then
    ARM_RESULT="self"
    break
  fi
  HOOKS_PATH=$(git -C "$TOPLEVEL" config --get core.hooksPath 2>/dev/null)
  if path_is_floor "$HOOKS_PATH"; then
    ARM_RESULT="other"
    break
  fi
  [ "$ARM_TRY" -ge 8 ] && break
  ARM_TRY=$((ARM_TRY + 1))
  # A sleep that takes no fraction just retries at once.
  sleep 0.05 2>/dev/null || true
done

if [ "$ARM_RESULT" = "self" ] && [ -n "$DEAD_OLD" ]; then
  printf 'house: core.hooksPath pointed at %s, which is not a directory (a moved repo?); re-armed to %s%s\n' "$DEAD_OLD" "$FLOOR_DIR" "$FIXED_SUFFIX"
elif [ "$ARM_RESULT" = "self" ]; then
  printf 'house: armed git hooks (core.hooksPath=%s)%s\n' "$FLOOR_DIR" "$FIXED_SUFFIX"
elif [ "$ARM_RESULT" = "other" ]; then
  [ -n "$FIXED" ] && printf 'house: restored the execute bit on the git-hook floor:%s\n' "${FIXED_SUFFIX#; restored the execute bit on:}"
else
  printf 'house: could not set core.hooksPath to %s (git config refused); the git-hook floor is NOT armed%s\n' "$FLOOR_DIR" "$FIXED_SUFFIX"
fi
exit 0
