#!/usr/bin/env bash
# Shared functions for the house git-hook floor (.githooks/*.d/10-house-branch).
#
# Managed by house: .house/lock.json records it, so a local edit is reported as
# tamper. Put your own logic in a hook of your own under .githooks/<hook>.d/.
#
# SOURCED, never executed: every function returns and none exits. Bash 3.2 compatible
# (macOS /bin/bash): no associative arrays, no mapfile, no `${x,,}`. See ADR 0013.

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

# Declared so that `set -u` is safe for a caller that probes them first.
HOUSE_POLICY="${HOUSE_POLICY-}"
HOUSE_PROTECTED="${HOUSE_PROTECTED-}"
HOUSE_CARVEOUTS="${HOUSE_CARVEOUTS-}"
HOUSE_TOPLEVEL="${HOUSE_TOPLEVEL-}"
HOUSE_MANIFEST_SOURCE="${HOUSE_MANIFEST_SOURCE-}"

# Used only when jq is absent: prints the same P/B/C lines as the jq filter below. It
# stands in single quotes, so it must not contain one.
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

# Prints the worktree root and sets HOUSE_TOPLEVEL. Returns 1 in a bare repo, which
# the guards let pass.
house_toplevel() {
  HOUSE_TOPLEVEL=$(git rev-parse --show-toplevel 2>/dev/null) || return 1
  [ -n "$HOUSE_TOPLEVEL" ] || return 1
  printf '%s\n' "$HOUSE_TOPLEVEL"
  return 0
}

# house_manifest_read <toplevel> [rev ...]: reads house.json into HOUSE_POLICY,
# HOUSE_PROTECTED and HOUSE_CARVEOUTS (newline lists), and names what it read in
# HOUSE_MANIFEST_SOURCE.
#
# From a COMMIT, `HEAD` or the revs given in order, since a session can rewrite the
# working tree; that copy counts only when no rev has a house.json (a repo with no
# commit yet). --no-replace-objects, because `git replace` changes what an object
# reads as with no commit and no push.
#
#   0  read it
#   1  no house.json anywhere: the repo has not adopted house, fail open
#   2  refuse: it exists but cannot be read, or cannot be known to be absent. The
#      message is already on stderr.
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
    json=$(git -C "$top" --no-replace-objects cat-file blob "$rev:house.json" 2>/dev/null </dev/null) && {
      HOUSE_MANIFEST_SOURCE="$rev:house.json"
      found=0
      break
    }
    json=""
    # rev-parse exits 1 only when the commit has no such path. Anything else is a blob or
    # a tree that a partial clone never fetched: unreadable, not absent.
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

# house_can_read_back <text>: bash keeps a here-document in a temporary file, and when it
# cannot write one the loop that reads it never runs, which would pass as "nothing to
# refuse" (#1098). So the caller asks first, with the text it is about to read, and
# refuses on 1; the message is already on stderr. Bash 5.1 and newer use a file only for
# a long text, so it is asked for twice the length: the lists made from <text> can be
# longer than it is.
house_can_read_back() {
  { : <<<"$1$1"; } 2>/dev/null && return 0
  printf 'house: bash could not write a temporary file, so this hook cannot check the branch policy.\n' >&2
  printf 'house: refusing rather than guessing; a full disk or a read-only temporary folder is the usual cause.\n' >&2
  printf 'house: free some space from your own shell, then run the git command again.\n' >&2
  return 1
}

# house_manifest_parse <json>: for a caller that holds the text and has set
# HOUSE_MANIFEST_SOURCE. Returns 0 or 2, as house_manifest_read does.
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

  house_can_read_back "$raw" || return 2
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
  # The PreToolUse hook falls back to the same pair.
  [ -n "$HOUSE_PROTECTED" ] || HOUSE_PROTECTED="master${nl}main${nl}"
  return 0
}

# house_manifest_strict <why> [extra protected, newline list]: the policy when nothing
# trustworthy can be read. The extra names can only add to what is protected.
house_manifest_strict() {
  local nl='
'
  HOUSE_POLICY="pr"
  HOUSE_PROTECTED="master${nl}main${nl}${2:-}"
  HOUSE_CARVEOUTS=""
  HOUSE_MANIFEST_SOURCE="the strict default ($1)"
  return 0
}

# The policy rule both branch guards apply (ADR 0027). The TRUSTED source is the commit
# that already governs the branch: its own tip for reference-transaction; for pre-push
# the remote's commit, else the remote-tracking ref as a stand-in. HEAD is what the
# committer controls.
#
#   1. house_head_read reads HEAD's manifest once. The caller exits on 2.
#   2. Policy, names and carve-outs come from the trusted source when its manifest
#      reads; from HEAD when that commit is no stand-in and has none at all; and from
#      the strict default otherwise.
#   3. HEAD's protected names are always added.

# house_head_read <toplevel>: step 1, kept in HOUSE_HEAD_*.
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

# house_source_read <toplevel> <object> <label>: reads the trusted source's manifest
# from a blob name into HOUSE_*. Returns 0, 1 when there is no such blob, or 2 when it
# cannot be read, which is no refusal by itself, so the error is not printed. Keeps the
# last <object>, since the refs of one run usually share a manifest.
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
      # As in house_manifest_read: only 1 means absent, so HEAD must not stand in.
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

# house_policy_decide <source-state> <why>: steps 2 and 3, into HOUSE_*. The state is
# `read` (HOUSE_* hold the source's reading), `missing` (it has no house.json),
# `unreadable`, or `absent` (no source, or a stand-in with no house.json). <why> names
# the strict default's reason. Returns 1 when there is no manifest anywhere, which
# fails open (ADR 0002).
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

# Prints the current branch, or returns 1 on a detached HEAD.
house_branch() {
  local b
  b=$(git symbolic-ref --quiet --short HEAD 2>/dev/null) || return 1
  [ -n "$b" ] || return 1
  printf '%s\n' "$b"
  return 0
}

# Where git set core.ignorecase (macOS by default), refs/heads/MAIN and refs/heads/main
# are one loose file, so a move of one moves the other.
HOUSE_IGNORECASE=""
house_ignorecase() {
  if [ -z "$HOUSE_IGNORECASE" ]; then
    HOUSE_IGNORECASE=$(git config --bool core.ignorecase 2>/dev/null) || HOUSE_IGNORECASE=false
  fi
  [ "$HOUSE_IGNORECASE" = true ]
}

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

# Reads NUL-ended paths on stdin: true only when there is one and every one matches a
# carve-out glob. Same predicate as carve_out_satisfied in the PreToolUse hook.
house_paths_carved_out() {
  local path glob ok=1
  while IFS= read -r -d '' path; do
    ok=1
    while IFS= read -r glob; do
      [ -z "$glob" ] && continue
      # shellcheck disable=SC2254 # $glob is a house.json pattern; `*` crosses `/`
      case "$path" in
        $glob) ok=0; break ;;
      esac
    done <<EOF
$HOUSE_CARVEOUTS
EOF
    [ "$ok" -ne 0 ] && return 1
  done
  return "$ok"
}

# house_only_carve_outs [<old> <new>]: true only when a change touches carve-out paths and
# nothing else: the one from commit <old> to <new>, or what is staged. False when git
# fails, also partway through its list. For the caller's HOUSE_TOPLEVEL.
#
# Plumbing, because the user's config bends what `git diff` lists (#1096). -z, or a name
# that is not plain ASCII comes quoted. --no-renames, so a move lists the path it left as
# well as the one it took. No --diff-filter: every kind of change counts. -r for what is
# staged too, or a sparse index gives a folder in place of the files in it.
house_only_carve_outs() {
  local list base
  [ -n "$HOUSE_CARVEOUTS" ] || return 1
  if [ "$#" -eq 2 ]; then
    list=(diff-tree -r)
  else
    list=(diff-index -r --cached --ita-invisible-in-index)
    # Before the first commit there is no HEAD, and what is staged is new to an empty tree.
    # Asked by hash-object, since a SHA-256 repo has another name for that.
    base=$(git -C "$HOUSE_TOPLEVEL" rev-parse --verify --quiet HEAD 2>/dev/null </dev/null) ||
      base=$(git -C "$HOUSE_TOPLEVEL" hash-object -t tree /dev/null 2>/dev/null) || return 1
    set -- "$base"
  fi
  git -C "$HOUSE_TOPLEVEL" --no-replace-objects "${list[@]}" -z --name-only --no-renames \
    --ignore-submodules=none "$@" -- 2>/dev/null </dev/null | house_paths_carved_out
  [ "${PIPESTATUS[*]}" = "0 0" ]
}

# house_refuse <hook> <first line> [more lines...]: always returns 1.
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
