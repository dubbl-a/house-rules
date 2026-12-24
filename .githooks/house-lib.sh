#!/usr/bin/env bash
# Shared functions for the house git-hook floor (.githooks/*.d/10-house-branch).
#
# Managed by house: `house render` writes this file and .house/lock.json
# records it, so a local edit is reported as tamper. Put your own logic in a
# hook of your own under .githooks/<hook>.d/ instead.
#
# This file is SOURCED, never executed: every function returns, none exits, so
# a guard keeps control of its own exit code. Bash 3.2 compatible (macOS
# /bin/bash): no associative arrays, no mapfile, no `${x,,}`.
#
# Why a git hook at all: git is where a ref is actually resolved, so the
# branch a command lands on is a fact here, not a guess from command text.
# See ADR 0013 and issue #58.

# With lazy fetching off, git reports a tree a partial clone never fetched as
# a path that is not there, which reads as a repo with no house.json (#913).
unset GIT_NO_LAZY_FETCH
# A relative path in any of these names nothing once a read runs `git -C` (#916).
for _var in GIT_DIR GIT_COMMON_DIR GIT_OBJECT_DIRECTORY; do
  case "${!_var:-}" in
    "" | /* | ?:/*) ;;
    *) export "$_var=$PWD/${!_var}" ;;
  esac
done

# Globals the readers below set, pre-declared so `set -u` is safe for a caller
# that probes them before reading a manifest.
HOUSE_POLICY="${HOUSE_POLICY-}"
HOUSE_PROTECTED="${HOUSE_PROTECTED-}"
HOUSE_CARVEOUTS="${HOUSE_CARVEOUTS-}"
HOUSE_TOPLEVEL="${HOUSE_TOPLEVEL-}"
HOUSE_MANIFEST_SOURCE="${HOUSE_MANIFEST_SOURCE-}"

# The node fallback for reading house.json, used only when jq is absent. Kept
# as a single-quoted string, so it must not contain a single quote. It reads
# the manifest on stdin, prints the same P/B/C line protocol the jq filter
# below prints, and exits non-zero on anything it cannot read as the expected
# shape.
HOUSE_NODE_READER='
try {
  var fs = require("fs");
  var m = JSON.parse(fs.readFileSync(0, "utf8"));
  if (m === null || typeof m !== "object" || Array.isArray(m)) process.exit(1);
  var out = ["P" + (m.branchPolicy == null ? "pr" : String(m.branchPolicy))];
  var pb = m.protectedBranches == null ? ["master", "main"] : m.protectedBranches;
  var co = m.carveOuts == null ? [] : m.carveOuts;
  if (!Array.isArray(pb) || !Array.isArray(co)) process.exit(1);
  for (var i = 0; i < pb.length; i++) out.push("B" + String(pb[i]));
  for (var j = 0; j < co.length; j++) out.push("C" + String(co[j]));
  process.stdout.write(out.join("\n") + "\n");
} catch (e) {
  process.exit(1);
}
'

# house_toplevel: prints the worktree root and sets HOUSE_TOPLEVEL.
# Returns 1 when there is none (a bare repo), which every guard treats as
# "not our business" rather than an error.
house_toplevel() {
  HOUSE_TOPLEVEL=$(git rev-parse --show-toplevel 2>/dev/null) || return 1
  [ -n "$HOUSE_TOPLEVEL" ] || return 1
  printf '%s\n' "$HOUSE_TOPLEVEL"
  return 0
}

# house_manifest_read <toplevel> [rev ...]: reads house.json into HOUSE_POLICY,
# HOUSE_PROTECTED (newline list) and HOUSE_CARVEOUTS (newline list), and names
# what it read in HOUSE_MANIFEST_SOURCE.
#
# The manifest is read from a COMMIT, not from the working tree: `HEAD` by
# default, or the revs given, in order. One Write to the working-tree
# house.json would otherwise turn every layer of the policy off, and a policy a
# session can rewrite in place is not a policy. The working-tree copy is the
# last resort, used only when no given rev has a house.json at all, which is
# the repo that adopted house before its first commit.
#
# The read goes through --no-replace-objects. A replace ref rewrites what an
# object reads as without moving a single ref and without a commit or a push,
# so `git replace -f master <side-branch>` would otherwise hand this function
# the house.json of a branch that never passed a PR.
#
#   0  read it
#   1  no house.json anywhere: the repo has not adopted house, fail open
#   2  refuse: the manifest exists but cannot be read (bad JSON, unexpected
#      shape, no JSON reader on PATH, or a blob a partial clone never fetched
#      and cannot fetch now), or the tree that would name it was never
#      fetched. Existence signals adoption, so
#      unreadable policy denies rather than guesses, the same posture the
#      PreToolUse hook takes when jq is missing. The message is already on
#      stderr when this returns.
house_manifest_read() {
  local top="$1" rev json found named
  shift
  HOUSE_POLICY=""
  HOUSE_PROTECTED=""
  HOUSE_CARVEOUTS=""
  HOUSE_MANIFEST_SOURCE=""
  [ "$#" -gt 0 ] || set -- HEAD

  json=""
  found=1
  for rev in "$@"; do
    [ -n "$rev" ] || continue
    # cat-file, not show: plumbing, one process, no pager, and it fails
    # quietly on an unborn HEAD or a rev this clone does not have.
    json=$(git -C "$top" --no-replace-objects cat-file blob "$rev:house.json" 2>/dev/null </dev/null) && {
      HOUSE_MANIFEST_SOURCE="$rev:house.json"
      found=0
      break
    }
    json=""
    # A partial clone that never fetched it, offline: git can name a blob it
    # cannot read, or cannot read the tree that would name it. Either is
    # unreadable, not absent: rev-parse exits 1 only when the commit has no
    # such path, and a rev that is no commit has no manifest to read.
    named=0
    git -C "$top" --no-replace-objects rev-parse --verify --quiet "$rev:house.json" >/dev/null 2>&1 </dev/null || named=$?
    if [ "$named" -ne 1 ] && git -C "$top" --no-replace-objects rev-parse --verify --quiet "$rev^{commit}" >/dev/null 2>&1 </dev/null; then
      HOUSE_MANIFEST_SOURCE="$rev:house.json"
      printf 'house: %s cannot be read here, so it is not known to be absent.\n' "$HOUSE_MANIFEST_SOURCE" >&2
      printf 'house: refusing rather than guessing; in a partial clone, reconnect to the remote and run git cat-file blob %s to fetch it.\n' "$HOUSE_MANIFEST_SOURCE" >&2
      return 2
    fi
  done
  if [ "$found" -ne 0 ]; then
    [ -f "$top/house.json" ] || return 1
    json=$(cat "$top/house.json" 2>/dev/null) || json=""
    HOUSE_MANIFEST_SOURCE="$top/house.json"
  fi
  house_manifest_parse "$json"
}

# house_manifest_parse <json>: the parsing half of house_manifest_read, for a
# caller that already holds the manifest text (and has set
# HOUSE_MANIFEST_SOURCE). Returns 0 or 2, as house_manifest_read does.
house_manifest_parse() {
  local json="$1" raw rc line nl
  nl='
'
  HOUSE_POLICY=""
  HOUSE_PROTECTED=""
  HOUSE_CARVEOUTS=""
  rc=0
  if command -v jq >/dev/null 2>&1; then
    raw=$(printf '%s\n' "$json" | jq -r '
      "P" + ((.branchPolicy // "pr") | tostring),
      ((.protectedBranches // ["master","main"])[] | "B" + tostring),
      ((.carveOuts // [])[] | "C" + tostring)
    ' 2>/dev/null) || rc=$?
  elif command -v node >/dev/null 2>&1; then
    raw=$(printf '%s\n' "$json" | node -e "$HOUSE_NODE_READER" 2>/dev/null) || rc=$?
  else
    printf 'house: neither jq nor node is on PATH, so %s cannot be read.\n' "$HOUSE_MANIFEST_SOURCE" >&2
    printf 'house: refusing rather than guessing the branch policy; install jq (brew install jq) or node.\n' >&2
    printf 'house: this hook ran with PATH=%s; if jq or node is installed but not there, git was likely\n' "${PATH:-}" >&2
    printf 'house: started with a narrower PATH (Claude Code 2.1.326 and later create worktrees that way),\n' >&2
    printf 'house: so put jq or node in one of those folders, or run the git command from your own shell.\n' >&2
    return 2
  fi

  if [ "$rc" -ne 0 ]; then
    printf 'house: %s is not valid JSON, or its branch policy fields are not the expected shape.\n' "$HOUSE_MANIFEST_SOURCE" >&2
    printf 'house: refusing rather than guessing; fix it (node .house/check.mjs names the error).\n' >&2
    return 2
  fi

  while IFS= read -r line; do
    case "$line" in
      P*) HOUSE_POLICY="${line#P}" ;;
      B*) HOUSE_PROTECTED="$HOUSE_PROTECTED${line#B}$nl" ;;
      C*) HOUSE_CARVEOUTS="$HOUSE_CARVEOUTS${line#C}$nl" ;;
    esac
  done <<EOF
$raw
EOF

  [ -n "$HOUSE_POLICY" ] || HOUSE_POLICY="pr"
  # An empty protectedBranches list falls back to the same pair the PreToolUse
  # hook falls back to, so the two enforcement points cannot disagree about
  # what is protected.
  [ -n "$HOUSE_PROTECTED" ] || HOUSE_PROTECTED="master${nl}main${nl}"
  return 0
}

# house_manifest_strict <why> [extra protected, newline list]: sets the policy a
# guard applies when the commit that should carry it cannot be read and nothing
# trustworthy stands in for it: `pr`, no carve-outs, and the default protected
# pair plus any extra names. The caller may pass the names HEAD (or the working
# tree) protects: those can only ADD to what is protected, and nothing a
# session controls can set the policy looser than `pr` here. Names <why> in
# HOUSE_MANIFEST_SOURCE.
house_manifest_strict() {
  local nl='
'
  HOUSE_POLICY="pr"
  HOUSE_PROTECTED="master${nl}main${nl}${2:-}"
  HOUSE_CARVEOUTS=""
  HOUSE_MANIFEST_SOURCE="the strict default ($1)"
  return 0
}

# The policy rule both branch guards apply (ADR 0027), in one place so no path
# of either hook can drift from it. For a branch being moved or pushed there is
# a TRUSTED source, the commit that already governs that branch (its own tip
# for reference-transaction; the remote's commit, else the remote-tracking ref,
# for pre-push), and there is HEAD, which the committer controls:
#
#   1. HEAD's manifest (the working tree's when HEAD has none) is read once,
#      by house_head_read. One that exists and cannot be read refuses the hook
#      outright; the caller exits on 2.
#   2. The policy, names and carve-outs come from the trusted source: its own
#      when it has a readable manifest; HEAD's reading when it is the real
#      commit (not a stand-in) and has none at all (a branch that never
#      adopted house); the strict default (`pr`, master and main, no
#      carve-outs) when its manifest cannot be read, when a stand-in has none,
#      or when there is no trusted source.
#   3. HEAD's protected names are always added. HEAD never sets the policy,
#      except through the missing-manifest path of step 2.
#
# The caller then refuses when the policy is `pr` and the branch is in
# HOUSE_PROTECTED, subject to its own allow conditions.

# house_head_read <toplevel>: step 1. Reads HEAD (then the working tree) once
# and keeps the reading in HOUSE_HEAD_*. Returns what house_manifest_read does.
HOUSE_HEAD_RC=1
HOUSE_HEAD_POLICY=""
HOUSE_HEAD_PROTECTED=""
HOUSE_HEAD_CARVEOUTS=""
HOUSE_HEAD_SOURCE=""
house_head_read() {
  HOUSE_HEAD_RC=0
  house_manifest_read "$1" || HOUSE_HEAD_RC=$?
  HOUSE_HEAD_POLICY="$HOUSE_POLICY"
  HOUSE_HEAD_PROTECTED="$HOUSE_PROTECTED"
  HOUSE_HEAD_CARVEOUTS="$HOUSE_CARVEOUTS"
  HOUSE_HEAD_SOURCE="$HOUSE_MANIFEST_SOURCE"
  return "$HOUSE_HEAD_RC"
}

# house_source_read <toplevel> <object> <label>: reads the trusted source's
# manifest from <object>, a blob name (`<rev>:house.json`, or a blob id),
# for step 2. Returns 0 when read into HOUSE_*, 1 when there is no such blob,
# 2 when it cannot be read. Its parse error is not printed, since an
# unreadable source is not a refusal by itself: step 2 applies the strict
# default. A one-entry cache keyed on <object>, because the refs one hook run
# reads usually share a manifest, so a run of refs sharing one parses it once.
HOUSE_SRC_KEY=""
HOUSE_SRC_RC=1
HOUSE_SRC_POLICY=""
HOUSE_SRC_PROTECTED=""
HOUSE_SRC_CARVEOUTS=""
HOUSE_SRC_LABEL=""
house_source_read() {
  local json
  if [ "$2" != "$HOUSE_SRC_KEY" ]; then
    HOUSE_SRC_KEY="$2"
    HOUSE_SRC_LABEL="$3"
    HOUSE_MANIFEST_SOURCE="$3"
    HOUSE_SRC_RC=0
    if json=$(git -C "$1" --no-replace-objects cat-file blob "$2" 2>/dev/null </dev/null); then
      house_manifest_parse "$json" 2>/dev/null || HOUSE_SRC_RC=$?
    else
      # rev-parse exits 1 only when the commit has no such path. A blob it can
      # name, or a tree it cannot read, is a manifest this partial clone never
      # fetched: unreadable, so HEAD's reading must not stand in for it.
      git -C "$1" --no-replace-objects rev-parse --verify --quiet "$2" >/dev/null 2>&1 </dev/null || HOUSE_SRC_RC=$?
      [ "$HOUSE_SRC_RC" -eq 1 ] || HOUSE_SRC_RC=2
    fi
    HOUSE_SRC_POLICY="$HOUSE_POLICY"
    HOUSE_SRC_PROTECTED="$HOUSE_PROTECTED"
    HOUSE_SRC_CARVEOUTS="$HOUSE_CARVEOUTS"
  fi
  HOUSE_POLICY="$HOUSE_SRC_POLICY"
  HOUSE_PROTECTED="$HOUSE_SRC_PROTECTED"
  HOUSE_CARVEOUTS="$HOUSE_SRC_CARVEOUTS"
  HOUSE_MANIFEST_SOURCE="$HOUSE_SRC_LABEL"
  return "$HOUSE_SRC_RC"
}

# house_policy_decide <source-state> <why>: steps 2 and 3, after
# house_head_read. <source-state> is `read` (house_source_read returned 0, so
# HOUSE_* hold the trusted source's reading), `missing` (the trusted source
# has no house.json), `unreadable` (it has one that cannot be read) or `absent`
# (there is no trusted source, or only a stand-in with no house.json). <why>
# names the strict default's reason.
# Leaves the decided policy, names and carve-outs in HOUSE_*. Returns 0, or 1
# when the missing-manifest path finds no manifest anywhere (fail open, ADR
# 0002), which the caller treats as "not this guard's business".
house_policy_decide() {
  local nl='
' head_names=""
  [ "$HOUSE_HEAD_RC" -eq 0 ] && head_names="$HOUSE_HEAD_PROTECTED"
  case "$1" in
    read)
      HOUSE_PROTECTED="$HOUSE_PROTECTED$nl$head_names"
      ;;
    missing)
      HOUSE_POLICY="$HOUSE_HEAD_POLICY"
      HOUSE_PROTECTED="$HOUSE_HEAD_PROTECTED"
      HOUSE_CARVEOUTS="$HOUSE_HEAD_CARVEOUTS"
      HOUSE_MANIFEST_SOURCE="$HOUSE_HEAD_SOURCE"
      [ "$HOUSE_HEAD_RC" -eq 0 ] || return 1
      ;;
    *)
      house_manifest_strict "${2:-no readable manifest governs this branch}" "$head_names"
      ;;
  esac
  return 0
}

# house_branch: prints the current branch name. A detached HEAD prints nothing
# and returns 1 (there is no branch to protect, so guards exit 0 on it).
house_branch() {
  local b
  b=$(git symbolic-ref --quiet --short HEAD 2>/dev/null) || return 1
  [ -n "$b" ] || return 1
  printf '%s\n' "$b"
  return 0
}

# house_ignorecase: true when core.ignorecase is true, as git sets it on a
# filesystem that folds case (macOS by default). There refs/heads/MAIN and
# refs/heads/main are one loose file, so a move of one moves the other. Asked of
# git once per hook run.
HOUSE_IGNORECASE=""
house_ignorecase() {
  if [ -z "$HOUSE_IGNORECASE" ]; then
    HOUSE_IGNORECASE=$(git config --bool core.ignorecase 2>/dev/null) || HOUSE_IGNORECASE=false
  fi
  [ "$HOUSE_IGNORECASE" = true ]
}

# house_is_protected <name>: exact match against HOUSE_PROTECTED, or a match in
# any case where house_ignorecase.
house_is_protected() {
  local want="$1" p found=1 folded=0
  if house_ignorecase && ! shopt -q nocasematch; then
    shopt -s nocasematch
    folded=1
  fi
  while IFS= read -r p; do
    [ -z "$p" ] && continue
    if [[ "$want" == "$p" ]]; then
      found=0
      break
    fi
  done <<EOF
$HOUSE_PROTECTED
EOF
  [ "$folded" -eq 0 ] || shopt -u nocasematch
  return "$found"
}

# house_carve_out_satisfied <newline-separated paths>: true (0) only when
# HOUSE_CARVEOUTS is non-empty AND every path matches at least one carve-out
# glob under shell `case` semantics (`*` crosses `/`). An empty path list is
# NOT satisfied, so "nothing changed" cannot be mistaken for "carve-out only".
# Same predicate as carve_out_satisfied in the PreToolUse hook.
house_carve_out_satisfied() {
  local paths="$1" path glob ok
  [ -z "$HOUSE_CARVEOUTS" ] && return 1
  [ -z "$paths" ] && return 1
  while IFS= read -r path; do
    [ -z "$path" ] && continue
    ok=1
    while IFS= read -r glob; do
      [ -z "$glob" ] && continue
      # Intentional unquoted glob expansion: $glob is a house.json pattern,
      # matched as a shell glob (so `*` crosses `/`), not a literal string.
      # shellcheck disable=SC2254
      case "$path" in
        $glob) ok=0; break ;;
      esac
    done <<EOF
$HOUSE_CARVEOUTS
EOF
    [ "$ok" -ne 0 ] && return 1
  done <<EOF
$paths
EOF
  return 0
}

# house_refuse <hook> <first line> [more lines...]: the one refusal block every
# guard prints, so the wording cannot drift between them. Always returns 1, so
# a guard can `house_refuse ... ; exit $?`.
house_refuse() {
  local hook="$1" first repo top
  shift
  first="this operation"
  if [ "$#" -gt 0 ]; then
    first="$1"
    shift
  fi
  top="${HOUSE_TOPLEVEL:-}"
  if [ -z "$top" ]; then
    top=$(git rev-parse --show-toplevel 2>/dev/null) || top=""
  fi
  repo="${top##*/}"
  [ -n "$repo" ] || repo="repo"

  printf 'house %s: refusing %s\n' "$hook" "$first" >&2
  while [ "$#" -gt 0 ]; do
    printf '  %s\n' "$1" >&2
    shift
  done
  printf '\n' >&2
  printf 'This branch needs a PR. Work in a worktree: enter one through the harness'"'"'s worktree tool\n' >&2
  printf '(inside the Bash sandbox a manual `git worktree add` fails read-only), or run:\n' >&2
  printf '  git worktree add -b kind/short-name ../%s-kind-short-name\n' "$repo"  >&2
  printf 'then commit there and open a PR.\n' >&2
  return 1
}
