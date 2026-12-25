#!/usr/bin/env bash
# PreToolUse hook (Bash, Monitor, Edit, Write, MultiEdit, NotebookEdit, and
# every MCP tool, of which it decides those whose name carries a write verb),
# and PreSkillShellCommand hook for a skill's inline command (#572), in repos
# that have adopted house. ADR 0029 holds the design and what it lets through;
# ADR 0013 holds why the git hooks, not this one, enforce the branch policy.
#
# It stops an agent's accidents. A spelling only someone trying to get past it
# would type is out of scope: it gets a line in ADR 0029, never code here.
#
# Refused in every adopted repo, whatever its policy and floor:
#   - what turns the git-hook floor off: --no-verify, -n on a commit,
#     core.hooksPath, include.path, GIT_CONFIG_*, --config-env, --exec-path,
#     HUSKY=0, LEFTHOOK=0, a change to .githooks or the git directory, also
#     through a file or MCP tool (disable_scan, decide_target)
#   - plumbing that moves a protected branch or rewrites an object, and the same
#     in the body of a configured alias (git_scan, alias_scans)
#   - a commit, push or history command aimed at a repository it names through a
#     computed, missing or bare -C, GIT_DIR or --git-dir (named_target_scan)
# Refused unless branchPolicy is `direct`:
#   - making a branch where the command may touch the main checkout, which every
#     session shares, whatever the github module says
#   - git send-pack, which no git hook sees (github module on)
#   - and only where the floor is not armed, by a small strict reader that refuses
#     what it cannot read (unarmed_scan, github module on): a commit or a history
#     command on a protected branch, a push it cannot read as naming other
#     branches, an unknown or computed git verb. Where the floor is armed, git's
#     own hooks decide all of these and nothing is asked here.
#
# "Armed" (floor_is_armed) is read from the checkout, never from the command:
# core.hooksPath resolves to its .githooks (or the main checkout's), the seven
# vendored files are executable, the folder is what HEAD tracks and clean, git is
# 2.28 or newer, and the bytes are vouched for by the installed plugin's copy or
# by a merge: HEAD's .githooks is the one on the remote-tracking default branch.
# The checkout a command starts in is armed on the spot where core.hooksPath is
# unset, or names a .githooks folder that is gone.
#
# The policy is house.json as HEAD has it; the working tree counts only where
# HEAD has none, and a replace ref never counts.
#
# Fails OPEN (exit 0, no output): a tool or an MCP name it does not decide; a
# command that names no git, hook, HUSKY or LEFTHOOK; a target outside a git repo
# or in one with no house.json (ADR 0002). It also does nothing where it never
# runs: a bare, safe or restricted session, and a cloud session without the plugin.
#
# Fails CLOSED (deny): jq missing; a payload that does not parse, names no path or
# whose command is not a string; a house.json that cannot be read; and any internal
# failure once the policy is read (the ERR and EXIT traps). hooks.json's onFailure
# blocks what never got to decide, a hook past its timeout included (ADR 0018).
#
# Reads the PreToolUse JSON payload on stdin and prints a `permissionDecision:
# deny` object, or nothing, and exits 0. Bash 3.2 and BSD tools (macOS): no
# associative arrays, no `mapfile`.
#
# `-E`: without it `trap ... ERR` does not reach into functions, and a failure in one
# would pass. No `-e`: a stray failure before the trap is armed fails open, as the
# adoption gates want. `-f`: a word such as `m?ster` must not expand against the
# hook's own cwd (#1).
set -Euf -o pipefail

payload=$(cat)

# Without jq neither the payload nor adoption can be read, so every call is refused,
# in any repo, in hand-written JSON.
if ! command -v jq >/dev/null 2>&1; then
  cat <<'EOF'
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "This hook could not find jq, so it cannot parse the tool call to check whether it disables the git-hook floor or targets a protected branch. Refusing until jq is installed, rather than letting commands through unchecked. Install jq: 'brew install jq' (macOS) or 'apt-get install jq' (Debian/Ubuntu), then retry."
  }
}
EOF
  exit 0
fi

# The plugin's own copy of the floor sits beside this hook. Its path is worked out
# with builtins: each process this hook starts is latency (#460).
_self="${BASH_SOURCE[0]:-$0}"
case "$_self" in
  /*/*|[!/]*/*) _self_dir="${_self%/*}" ;;
  /*) _self_dir=/ ;;
  *) _self_dir=. ;;
esac
SELF_DIR=$(cd "$_self_dir" >/dev/null 2>&1 && pwd || echo '')
FLOOR_SRC="$SELF_DIR/../modules/github/files/githooks"
# The seven vendored floor paths, relative to the hooks directory. Kept in
# step with the github module's files[] entries and with the checker's
# GUARD_FLOOR_FILES; a change to one is a change to all three.
FLOOR_RELPATHS="pre-commit pre-push reference-transaction house-lib.sh"
FLOOR_RELPATHS="$FLOOR_RELPATHS pre-commit.d/10-house-branch"
FLOOR_RELPATHS="$FLOOR_RELPATHS pre-push.d/10-house-branch"
FLOOR_RELPATHS="$FLOOR_RELPATHS reference-transaction.d/10-house-branch"

# git's own command names, from `git --list-cmds=builtins,main,others` on git 2.23
# and 2.54. While the floor is not armed, any other verb is refused.
GIT_VERBS=" add add--interactive am annotate apply archimport archive backfill
 bisect bisect--helper blame branch bugreport bundle cat-file check-attr
 check-ignore check-mailmap check-ref-format checkout checkout--worker
 checkout-index cherry cherry-pick citool clean clone column commit
 commit-graph commit-tree config count-objects credential credential-cache
 credential-cache--daemon credential-osxkeychain credential-store
 credential-wincred cvsexportcommit cvsimport cvsserver daemon describe
 diagnose diff diff-files diff-index diff-pairs diff-tree difftool
 difftool--helper env--helper fast-export fast-import fetch fetch-pack
 filter-branch filter-repo fmt-merge-msg for-each-ref for-each-repo
 format-patch fsck fsck-objects fsmonitor--daemon gc get-tar-commit-id grep
 gui gui--askpass gui--askyesno hash-object help history hook http-backend
 http-fetch http-push imap-send index-pack init init-db instaweb
 interpret-trailers last-modified legacy-stash log ls-files ls-remote ls-tree
 mailinfo mailsplit maintenance merge merge-base merge-file merge-index
 merge-octopus merge-one-file merge-ours merge-recursive
 merge-recursive-ours merge-recursive-theirs merge-resolve merge-subtree
 merge-tree mergetool mktag mktree multi-pack-index mv name-rev notes p4
 pack-objects pack-redundant pack-refs patch-id pickaxe prune prune-packed
 pull push quiltimport range-diff read-tree rebase rebase--interactive
 receive-pack reflog refs remote remote-ext remote-fd remote-ftp remote-ftps
 remote-http remote-https remote-testsvn repack replace replay repo
 request-pull rerere reset restore rev-list rev-parse revert rm send-email
 send-pack sh-i18n--envsubst shell shortlog show show-branch show-index
 show-ref sparse-checkout stage stash status stripspace submodule
 submodule--helper subtree svn switch symbolic-ref tag unpack-file
 unpack-objects update-index update-ref update-server-info upload-archive
 upload-archive--writer upload-pack var verify-commit verify-pack verify-tag
 version web--browse whatchanged worktree write-tree "
GIT_VERBS="${GIT_VERBS//$'\n'/ }"

# One jq pass for the payload: this hook runs on every call, so each process is
# latency the session pays. One line a field, with a one-character prefix so an
# empty value still holds its line: the tool, the event a deny answers
# (PreSkillShellCommand is a skill's inline command, #572), the cwd. What is left
# is the command, or for the other tools the targets to decide, one a line: a
# letter that says why, then a directory.
#   x  a Bash or Monitor command that is not a string, so nobody can tell what
#      would run (a Monitor call with no command is a WebSocket watch)
#   n  a file tool with no path
#   u  a write to git's per-user config; the directory is the cwd
#   p  a file tool's path with a .git or .githooks component; the directory is the
#      one holding the first of them
#   m  the same in any one-line string or object key of an MCP tool whose name says
#      it writes, but one that holds a web link, which is text and no path. MCP has no standard path field, and a server reads a relative
#      path from a base of its own, so for one that is not absolute it is the cwd.
# Paths are read as text, in any letter case, since on macOS .GITHOOKS is
# .githooks: no symlink is followed and no `..` resolved (ADR 0029).
payload_fields=$(jq -r --arg pwd "$PWD" '((.tool_name | strings) // "") as $t
  | (((.cwd | strings) // "") | if . == "" then $pwd else . end) as $cwd
  | ((.tool_input | objects) // {}) as $in
  | ([env.HOME + "/.gitconfig", env.HOME + "/.config/git/config", (env.XDG_CONFIG_HOME // "") + "/git/config"]
      | map(ascii_downcase)) as $user
  | def absolute: if startswith("/") then . else $cwd + "/" + . end;
    def target($why): if any($user[] == ascii_downcase; .) then "u" + $cwd
      else capture("^(?<top>(.*?(/|%2f))??)(\\.|%2e)git(hooks)?(/|%2f|$)"; "i").top
        | $why + (if startswith("/") then . else $cwd end) end;
    "t" + $t,
    "e" + (if .hook_event_name == "PreSkillShellCommand" then "PreSkillShellCommand" else "PreToolUse" end),
    "w" + $cwd,
    if $t == "Bash" or ($t == "Monitor" and (((.tool_input | type) != "object") or ($in | has("command")))) then
      if ($in.command | type) == "string" then "c" + $in.command else "x" + $cwd end
    elif $t | test("^(Edit|Write|MultiEdit|NotebookEdit)$") then
      (if $t == "NotebookEdit" then $in.notebook_path else $in.file_path end)
      | if type != "string" or . == "" then "n" + $cwd else absolute | target("p") end
    elif $t | test("^mcp__.*(write|edit|create|move|rename|delete|remove|append|patch|save|put|upload|update|copy|replace|insert)"; "i") then
      [$in | (.. | strings), (.. | objects | keys[])
        | select(test("(\\.|%2e)git|git/config"; "i") and (test("[\n\r]") | not))
        | sub("^file:(//[^/]*)?"; ""; "i") | select(contains("://") | not) | sub("^~(?=/)"; env.HOME // "~") | target("m")]
      | unique[]
    else empty end' <<<"$payload" 2>/dev/null) || payload_fields=''
# Valid JSON whose top level is not an object is no payload, and passes. Empty,
# malformed, or one the pass above failed on is unreadable, and is refused where
# the hook itself runs, the project directory the harness starts it in.
if [[ -z "$payload_fields" ]]; then
  _trim="${payload//[[:space:]]/}"
  if [[ -n "$_trim" ]] && jq -e 'type != "object"' <<<"$payload" >/dev/null 2>&1; then exit 0; fi
  payload_fields=$'t\nePreToolUse\nw'"$PWD"$'\nx'"$PWD"
fi
{ IFS= read -r tool_name; IFS= read -r hook_event; IFS= read -r payload_cwd; } <<<"$payload_fields"
targets="${payload_fields#*$'\n'*$'\n'}"
case "$targets" in *$'\n'*) targets="${targets#*$'\n'}" ;; *) exit 0 ;; esac
tool_name="${tool_name#t}"; hook_event="${hook_event#e}"; payload_cwd="${payload_cwd#w}"
cmd=''
case "$targets" in c*) MODE=bash; cmd="${targets#c}" ;; *) MODE=targets ;; esac

# The reason goes to jq on stdin: it can quote the payload, and Linux refuses to exec
# a program with an argument over 128 KB. The hand-written denies say PreToolUse,
# which blocks a skill's command too (#572).
deny() {
  printf '%s' "$1" | jq -Rs --arg ev "$hook_event" '{hookSpecificOutput: {hookEventName: $ev,
    permissionDecision: "deny", permissionDecisionReason: .}}'
  exit 0
}

# Any unexpected failure once the traps are armed, in decide_for_target. Hand-written
# JSON, since jq may be what failed, and its own trap goes first.
# shellcheck disable=SC2329 # invoked indirectly via `trap crashed ERR`
crashed() {
  trap - ERR EXIT
  cat <<'EOF'
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "house guard internal error in plugins/house/hooks/no-direct-master.sh; refusing rather than guessing. This is a bug in the guard, not a policy refusal: report the command that hit it."
  }
}
EOF
  exit 0
}

# A fatal shell error (an unset variable under `set -u`) exits non-zero without firing
# ERR, which the harness reads as no objection (#147). Every deliberate exit here is 0.
# shellcheck disable=SC2329 # invoked indirectly via `trap crashed_on_exit EXIT`
crashed_on_exit() {
  [[ "$?" -eq 0 ]] || crashed
}

# ── Text preparation ─────────────────────────────────────────────────────
# The command is read once, and this errs toward leaving text in: text left in
# can only cost a refusal, text wrongly removed hides a command.
#   - a comment goes only as a whole line that starts with `#`, holds no quote or
#     backslash and follows no line ending in a backslash
#   - a backslash goes as the shell reads it: with the backslash, newline or quote
#     behind it, or alone
#   - a message value goes (-m, --message, -F, --file), over several lines too,
#     unless it would expand: a `$` or a backtick in it is code. The one
#     substitution that goes is a `"$(cat <<'EOF' ... EOF)"`, whose body is text.
#     The flag must start a word (#17), and a bare value ends at a separator or a
#     redirect (#125). `git branch -m` is a rename, not a message, so its flag
#     becomes the equal `-M` first.
#   - a space in the path after cd, pushd or -C, quoted or behind a backslash,
#     becomes a character that splits no word, which add_path turns back
#   - quote characters go, and the `$` of a `$'...'` with them
# One sed over one line, newlines as SOH; `${cmd//...}` is quadratic on bash 3.2
# (#467). A SOH, STX or ETX already in the command becomes `_`.
SPACE=$'\x03'
prepare_text() {
  local nl=$'\x01' end=$'\x02' b='[[:space:]]' w='[^[:space:];|&' f here text dir p
  w+="$nl]"
  f="(^|[[:space:]$nl])(-a?m|--message|-F|--file)=?$b*"
  here="\"\\\$\\($b*cat$b*<<-?$b*"
  dir="(^|[[:space:]${nl};|&(])(-C|cd|pushd)$b+(--$b+)?"
  p="${nl}[:space:]\`\$;|&()<>"
  text=$(trap - ERR; printf '%s\nx' "$cmd" | LC_ALL=C tr '\001\002\003\n' '___\001' | LC_ALL=C sed -E "
    s/(^|[^\\\\]$nl)(#[^$nl'\"\\\\]*$nl)+/\\1/g
    s/(^|[^\\\\]$nl)(#[^$nl'\"\\\\]*$nl)+/\\1/g
    s/\\\\\\\\//g
    s/\\\\$nl//g
    s/\\\\['\"]//g
    :escaped
    s/(${dir}[^'\"$p]+)\\\\ /\\1$SPACE/g
    tescaped
    s/\\\\//g
    s/(git($b+-$w+($b+[^-[:space:];|&$nl]$w*)?)*$b+branch($b+-$w+)*$b+-)m$b/\\1M /g
    s/$nl$b*\\)\"/$end/g
    s/$f${here}['\"][A-Za-z0-9_]+['\"]${b}*${nl}[^$end]*$end/\\1/g
    s/$f${here}[A-Za-z0-9_]+${b}*${nl}[^$end\`\$]*$end/\\1/g
    s/$end/$nl)\"/g
    s/$f'[^']*'/\\1/g
    s/$f\"[^\"\`\$]*\"/\\1/g
    s/${f}[^[:space:]$nl'\"\`\$(&;|<>]*&>/\\1>/g
    s/${f}[^[:space:]$nl'\"\`\$(&;|<>]+/\\1/g
    :join
    s/($dir\"[^\"$p]+) /\1$SPACE/g
    s/($dir'[^'$p]+) /\1$SPACE/g
    tjoin
    s/\\\$?['\"]//g" | LC_ALL=C tr '\001' '\n') || crashed
  # A pipe that died mid-stream would hand back a cut-short command; the x proves
  # that the stream ended.
  [[ "$text" == *x ]] || crashed
  text="${text%x}"; cmd="${text%$'\n'}"
}
if [[ "$MODE" == bash ]]; then
  # The cheap exit, before the text costs a process and again after, since a
  # backslash can stand inside a word (`gi\t`).
  names_git() {
    case "$cmd" in *[gG][iI][tT]*|*[hH][oO][oO][kK]*|*HUSKY*|*LEFTHOOK*) return 0 ;; esac
    return 1
  }
  case "$cmd" in *\\*) ;; *) names_git || exit 0 ;; esac
  prepare_text
  names_git || exit 0
fi

# One clause per line: the text split on every shell separator, so a command chained
# behind an innocent one is read too (#1). Parentheses and backticks become spaces: a
# break there would move the rest of a command out of its clause. The substitution
# clears the ERR trap, so a failing sed fails the assignment in this shell, where the
# trap denies. One sed pass (#290), under LC_ALL=C: a byte that is not UTF-8 would
# stop it in a UTF-8 locale.
CLAUSES=''
split_clauses() {
  local nl=$'\\\n' soh=$'\x01'
  # The `&` of `>&` (2>&1) is no separator: it is hidden behind a control character
  # and restored at the end. `|&` is one break (#147).
  CLAUSES=$(trap - ERR; printf '%s' "$1" | LC_ALL=C sed \
      -e "s/>&/>$soh/g; s/||/$nl/g; s/|&/$nl/g; s/&&/$nl/g; s/;/$nl/g; s/&/$nl/g; s/|/$nl/g" \
      -e "s/[()\`]/ /g" -e "s/$soh/\\&/g")
}

# ── Shared predicates (the checker mirrors these definitions) ────────────
# True if branch $1 is in $protected_list, one name a line, in any case where the
# repo's core.ignorecase is true: there both are one ref (#982). One match and no
# here-string, since a push asks it for each part of each word (#945).
IGNORECASE=''
is_protected_branch() {
  local folded=1
  [[ -n "$1" ]] || return 1
  case $'\n'"$protected_list"$'\n' in *$'\n'"$1"$'\n'*) return 0 ;; esac
  shopt -s nocasematch
  case $'\n'"$protected_list"$'\n' in *$'\n'"$1"$'\n'*) folded=0 ;; esac
  shopt -u nocasematch
  [[ "$folded" -eq 0 ]] || return 1
  if [[ -z "$IGNORECASE" ]]; then
    IGNORECASE=$(trap - ERR; git "${git_dir_arg[@]}" config --bool core.ignorecase 2>/dev/null || true)
    IGNORECASE="${IGNORECASE:-false}"
  fi
  [[ "$IGNORECASE" == true ]]
}

# True if every path in $1, one a line, matches a carve-out glob under `case` (`*`
# crosses `/`). No paths at all is not carve-out-only.
carve_out_satisfied() {
  local path glob
  [[ -n "$carve_outs" && -n "$1" ]] || return 1
  while IFS= read -r path; do
    while IFS= read -r glob; do
      [[ -n "$glob" ]] || continue
      # shellcheck disable=SC2254 # $glob is a house.json pattern
      case "$path" in $glob) continue 2 ;; esac
    done <<<"$carve_outs"
    return 1
  done <<<"$1"
  return 0
}

# ── Reading one clause ───────────────────────────────────────────────────
# tokens TEXT sets the caller's `toks` to TEXT's words, nothing expanded (`-f` is
# on). Splitting by word costs no here-string, about a millisecond each on bash
# 3.2, and a heredoc is thousands of clauses (#314). A long text is split in the C
# locale, where each step costs about a fifth (#467); the split breaks only on
# ASCII blanks, so the words are the same bytes.
tokens() {
  local s="$1" IFS=$' \t\n'
  if [[ -n "${s:4096:1}" ]]; then local LC_ALL=C; fi
  # shellcheck disable=SC2206 # the split is the point
  toks=($s)
}
# git_split TEXT reads its first git command: GV_VERB is the first word after `git`
# that is no global option (the value-taking ones skipped), GV_ARGS the words after
# it, one a line, GV_DIRS the -C values, one a line, GV_CONF 1 when it carries a
# `-c`, and GV_ENV the variable or option that names its git directory or work tree.
# Returns 1 when there is no git command (GV_BAD=0) or its verb is not a literal
# word (GV_BAD=1). git_next reads the one after it, as inside a substitution.
GV_VERB=''; GV_ARGS=''; GV_BAD=0; GV_DIRS=''; GV_CONF=0; GV_ENV=''
git_split() {
  local toks=() i=0 n tok
  GV_VERB=''; GV_ARGS=''; GV_BAD=0; GV_DIRS=''; GV_CONF=0; GV_ENV=''
  tokens "$1"; n="${#toks[@]}"
  while [[ "$i" -lt "$n" ]]; do
    tok="${toks[$i]}"; i=$((i + 1))
    case "$tok" in
      GIT_DIR=*|GIT_WORK_TREE=*|GIT_COMMON_DIR=*) GV_ENV="${tok%%=*}"; continue ;;
      git|*/git) ;;
      *) continue ;;
    esac
    while [[ "$i" -lt "$n" ]]; do
      tok="${toks[$i]}"; i=$((i + 1))
      case "$tok" in
        -C) GV_DIRS+="${toks[$i]:-}"$'\n'; i=$((i + 1)) ;;
        -c) GV_CONF=1; i=$((i + 1)) ;;
        --git-dir|--work-tree) GV_ENV="$tok"; i=$((i + 1)) ;;
        --git-dir=*|--work-tree=*) GV_ENV="${tok%%=*}" ;;
        --namespace|--super-prefix|--config-env|--attr-source) i=$((i + 1)) ;;
        -*) ;;
        git|*/git) ;;   # a git where the verb should be starts a new command
        *'$'*|*'{'*) GV_BAD=1; return 1 ;;
        *)
          GV_VERB="$tok"
          # In one expansion: a loop that appended each word cost thousands of
          # steps on a long clause (#467).
          if [[ "$i" -lt "$n" ]]; then
            local IFS=$'\n'
            GV_ARGS="${toks[*]:$i}"$'\n'
          fi
          return 0 ;;
      esac
    done
    return 1
  done
  return 1
}
git_next() { git_split "$GV_ARGS"; }

# True when $1 is one of git's own command names (GIT_VERBS above).
verb_is_known() {
  case "$GIT_VERBS" in *" $1 "*) return 0 ;; esac
  return 1
}

# True for the verbs that write a commit, a push or history: what the floor
# decides where it is armed, and unarmed_scan where it is not.
moves_branch() {
  case "$1" in commit|push|merge|rebase|cherry-pick|revert|am|commit-tree) return 0 ;; esac
  return 1
}

# ── The checkouts a command may touch ────────────────────────────────────
# A SET, with no clause matched to a directory: the payload cwd, and every path
# after `cd`, `pushd` and `git -C` anywhere in the command, a subshell and a
# substitution included. A relative path is read from each directory already in
# the set. The payload cwd leaves it in two cases only, and never beside a path this
# cannot read: the command starts with a `cd` to a literal directory and holds no
# lone `&`, or every git command in it carries a literal `-C`. One pass over the
# clauses finds the set and what else does not depend on the checkout.
path_is_literal() {
  case "$1" in ''|-|*'$'*|*'`'*|*'{'*|*'}'*|*'*'*|*'?'*|*'['*|*[\<\>]*) return 1 ;; esac
  return 0
}
DIRS=()          # the set, physical paths; [0] is where the command starts
CWD_APART=0      # 1 while DIRS[0] is the payload cwd and may leave the set
STARTS_HERE=0    # 1 while DIRS[0], the checkout the command starts in, is decided
DIR_UNREAD=''    # the first path this cannot read: computed, `-`, popd, bare cd
MOVES=0          # a commit, push or history verb is present
VERB_UNREAD=0    # a git command whose verb is computed
VERBS_UNKNOWN='' # the verbs that are not git's own, one a line
SEND_PACK=0      # the word follows a `git`
CREATES=''       # the first checkout or switch that makes a branch
GOES_TO=''       # the branches a checkout or switch names, one a line
# Sets PHYS to directory $1 with its symlinks resolved, or to nothing when it
# cannot be entered. One inside a git directory stands for its checkout. With `cd`
# in this shell, where a subshell would cost a fork each.
phys_of() {
  local here="$PWD"
  PHYS=''
  if cd -P -- "$1" >/dev/null 2>&1; then
    PHYS="$PWD/"; PHYS="${PHYS%%/.git/*}"; PHYS="${PHYS%/}"; PHYS="${PHYS:-/}"
    cd -- "$here" >/dev/null 2>&1 || cd / || true
  fi
}
add_dir() {
  local i
  phys_of "$1"
  [[ -n "$PHYS" ]] || return 0
  for ((i = 0; i < ${#DIRS[@]}; i++)); do
    if [[ "${DIRS[$i]}" == "$PHYS" ]]; then
      [[ "$i" -ne 0 ]] || CWD_APART=0
      return 0
    fi
  done
  DIRS+=("$PHYS")
}
add_path() {
  local i n="${#DIRS[@]}" p="${1/#\~/$HOME}"
  p="${p//$SPACE/ }"
  if ! path_is_literal "$1"; then DIR_UNREAD="${DIR_UNREAD:-$p}"; return 0; fi
  case "$p" in
    /*) add_dir "$p" ;;
    # A path that is not there is no checkout, and the cwd stands for it.
    *) for ((i = 0; i < n; i++)); do add_dir "${DIRS[$i]}/$p"; done ;;
  esac
}
# Reads GV_ARGS of a checkout or switch into CREATES and GOES_TO.
read_checkout() {
  local letters='[bB]' toks=() i n tok flag='' name=''
  [[ "$GV_VERB" == checkout ]] || letters='[cC]'
  tokens "$GV_ARGS"; n="${#toks[@]}"
  for ((i = 0; i < n; i++)); do
    tok="${toks[$i]}"
    # shellcheck disable=SC2254 # $letters is a pattern
    case "$GV_VERB:$tok" in
      *:--) break ;;
      *:--orphan|switch:--create|switch:--force-create) flag="$tok"; name="${toks[$((i + 1))]:-}" ;;
      *:--*) continue ;;
      # Alone, in a cluster, or glued to the name: -b, -qb, -bnew.
      *:-*$letters*) flag="$tok"; name="${tok#*[bBcC]}"; [[ -n "$name" ]] || name="${toks[$((i + 1))]:-}" ;;
      *:-*) continue ;;
      # `checkout <branch> -- <path>` stays on its branch.
      *) [[ "${toks[$((i + 1))]:-}" == -- ]] || name="$tok" ;;
    esac
    break
  done
  if [[ -n "$flag" && -z "$CREATES" ]]; then CREATES="git $GV_VERB $flag"; fi
  if [[ -n "$name" ]]; then GOES_TO+="$name"$'\n'; fi
}
read_command() {
  local clause toks=() i n tok d lead='' cwd_needed=0 gits read_ok
  local re='^[[:space:]]*cd[[:space:]]+(--[[:space:]]+)?([^[:space:];&|<>]+)[[:space:]]*(&&|;|'$'\n'')'
  local lone='(^|[^&>|])&([^&>]|$)'
  [[ -d "$payload_cwd" ]] || payload_cwd=/
  if [[ "$cmd" =~ $re ]]; then
    d="${BASH_REMATCH[2]}"
    if path_is_literal "$d" && ! [[ "$cmd" =~ $lone ]]; then
      d="${d/#\~/$HOME}"; d="${d//$SPACE/ }"
      case "$d" in /*) ;; *) d="$payload_cwd/$d" ;; esac
      [[ ! -d "$d" ]] || lead="$d"
    fi
  fi
  add_dir "${lead:-$payload_cwd}"
  if [[ -z "$lead" ]]; then CWD_APART=1; fi
  split_clauses "$cmd"
  while IFS= read -r clause; do
    case "$clause" in *git*|*cd*|*pushd*|*popd*) ;; *) continue ;; esac
    tokens "$clause"
    n="${#toks[@]}"; i=0; gits=0
    while [[ "$i" -lt "$n" ]]; do
      tok="${toks[$i]}"; i=$((i + 1))
      case "$tok" in
        cd|pushd)
          # A flag before the path (`cd -P <p>`, `cd --`) is not the path.
          while [[ "$i" -lt "$n" && "${toks[$i]}" == -?* ]]; do i=$((i + 1)); done
          if [[ -n "$lead" ]]; then lead=''   # the leading cd, read above
          elif [[ "$i" -lt "$n" ]]; then add_path "${toks[$i]}"
          else DIR_UNREAD="${DIR_UNREAD:-$tok}"; fi ;;
        popd) DIR_UNREAD="${DIR_UNREAD:-popd}" ;;
        git|*/git) gits=$((gits + 1)) ;;
        send-pack) [[ "$gits" -eq 0 ]] || SEND_PACK=1 ;;
        GIT_DIR=*|GIT_WORK_TREE=*|GIT_COMMON_DIR=*|--git-dir=*|--work-tree=*) cwd_needed=1 ;;
      esac
    done
    [[ "$gits" -gt 0 ]] || continue
    git_split "$clause" || true
    while [[ -n "$GV_VERB" || "$GV_BAD" -eq 1 ]]; do
      read_ok=0
      while IFS= read -r d; do
        [[ -n "$d" ]] || continue
        if path_is_literal "$d"; then read_ok=1; fi
        add_path "$d"
        # The split freed the words of a substitution, so the verb is one of them
        # and the real one stands further on.
        case "$d" in *'$')
          for tok in "${toks[@]}"; do if moves_branch "$tok"; then MOVES=1; fi; done ;;
        esac
      done <<<"$GV_DIRS"
      if [[ "$GV_BAD" -eq 1 ]]; then gits=$((gits - read_ok)); VERB_UNREAD=1; break; fi
      if moves_branch "$GV_VERB"; then MOVES=1; fi
      case "$GV_VERB" in checkout|switch) read_checkout ;; esac
      if ! verb_is_known "$GV_VERB"; then
        # Perhaps a piece of a path (`-C "/x/repo (1)" commit`): that -C was not
        # read, and the real verb stands further on.
        read_ok=0
        for tok in "${toks[@]}"; do if moves_branch "$tok"; then MOVES=1; fi; done
        case $'\n'"$VERBS_UNKNOWN" in
          *$'\n'"$GV_VERB"$'\n'*) ;;
          *) VERBS_UNKNOWN+="$GV_VERB"$'\n' ;;
        esac
      fi
      gits=$((gits - read_ok))
      git_next || true
    done
    # A git with no literal -C of its own runs where the command starts.
    [[ "$gits" -le 0 ]] || cwd_needed=1
  done <<<"$CLAUSES"
  # A path this cannot read may lead back to it (`cd /tmp; ls; cd -`).
  if [[ -n "$DIR_UNREAD" ]]; then cwd_needed=1; add_dir "$payload_cwd"; fi
  [[ "$cwd_needed" -eq 0 ]] || CWD_APART=0
  return 0
}

# ── The disable list ─────────────────────────────────────────────────────
floor_deny() {
  local armed_hint=''
  # The refusal of a hooks-path spelling names the read-only way to ask whether
  # the floor is armed, so an agent that only wanted to know does not stop here.
  # shellcheck disable=SC2016 # the backticks are literal text in the message
  case "$1" in
    *[hH][oO][oO][kK][sS][pP][aA][tT][hH]*) armed_hint=' To check whether the floor is armed on this machine, run `node .house/check.mjs --floor-status`; it only reports.' ;;
  esac
  deny "Refusing '$1': it disables or moves the git-hook floor that enforces the branch policy in house.json. Commit on a feature branch and open a PR. This check reads the command's text and cannot tell data or a read from a write; if the command only carries text (a PR or issue body, a printf label), write that text to a file with the Write tool and pass the path (for example --body-file <path>); a command meant for the user goes in a fenced block for them to copy, not to the clipboard; anything else, give it to the user to run. Do not rephrase a real write.$armed_hint"
}
# Every entry is a literal. This list is fast feedback: floor_is_armed reads the floor
# itself on every branch-moving command, so a disable this misses shows up there.
disable_scan() {
  local clause="$1" toks=() i n tok commit_seen=0 sed_seen=0 floorish=0 keyed=0
  local has_git_tok=0 read_only=0 t
  # In any case: `rm .GITHOOKS/pre-push` removes the floor on macOS, and git reads a
  # config key so. An include can set core.hooksPath from a file outside the repo.
  shopt -s nocasematch
  case "$clause" in *.githooks*|*.git/config*|*.git/hooks*) floorish=1 ;; esac
  case "$clause" in *hookspath*|*include.path*|*includeif*) keyed=1 ;; esac
  shopt -u nocasematch
  tokens "$clause"
  n="${#toks[@]}"
  if [[ "$keyed" -eq 1 ]]; then
    # The keys count only where the clause runs git or assigns one with `=`: prose
    # that names a key does neither. `git config --get core.hooksPath` alone reads.
    case " $clause " in *[[:space:]/]git[[:space:]]*) has_git_tok=1 ;; esac
    if git_split "$clause" && [[ "$GV_VERB" == config ]]; then
      for t in "${toks[@]}"; do
        case "$t" in
          --get|--get-all|--get-regexp) read_only=1 ;;
          --add|--replace-all|--unset|--unset-all|--rename-section|--remove-section|--edit|-e|-c|--file|-f|--blob|*=*)
            read_only=0; break ;;
        esac
      done
    fi
  fi
  for ((i = 0; i < n; i++)); do
    tok="${toks[$i]}"
    case "$tok" in
      # git takes unambiguous abbreviations; --no-ver is ambiguous with
      # --no-verbose, so the list starts a letter later.
      --no-veri|--no-verif|--no-verify) floor_deny "$tok" ;;
      --config-env|--config-env=*|--exec-path|--exec-path=*) floor_deny "$tok" ;;
      GIT_CONFIG_*|GIT_EXEC_PATH|GIT_EXEC_PATH=*) floor_deny "$tok" ;;
      HUSKY=0|LEFTHOOK=0) floor_deny "$tok" ;;
    esac
    if [[ "$keyed" -eq 1 ]] && [[ "$has_git_tok" -eq 1 || "$tok" == *=* || "${toks[$((i + 1))]:-}" == =* ]]; then
      shopt -s nocasematch
      case "$tok" in
        *hookspath*) [[ "$read_only" -eq 1 ]] || floor_deny "$tok" ;;
        *include.path*|*includeif*) floor_deny "$tok" ;;
      esac
      shopt -u nocasematch
    fi
    if [[ "$tok" == commit ]]; then commit_seen=1; fi
    # `-n` is --no-verify's short form on a commit, in a cluster too.
    if [[ "$commit_seen" -eq 1 && "$tok" =~ ^-[A-Za-z]*n[A-Za-z]*$ ]]; then floor_deny "$tok"; fi
    # Reading the floor's files passes; a mutator in the same clause does not.
    if [[ "$floorish" -eq 1 ]]; then
      case "$tok" in
        rm|mv|cp|chmod|chflags|truncate|tee|install|ln) floor_deny "$tok" ;;
        sed) sed_seen=1 ;;
        -i|-i*) if [[ "$sed_seen" -eq 1 ]]; then floor_deny "sed -i"; fi ;;
        # One stream onto another goes nowhere near a file.
        '2>&1'|'1>&2'|'>&2'|'>&1') : ;;
        *'>'*) floor_deny "$tok" ;;
      esac
    fi
  done
  return 0
}
# The plumbing that moves a protected branch with no commit and no push, which no hook
# sees on a git older than 2.28. Deleting a local branch is not here: the remote still
# has it, and the floor allows it.
git_scan() {
  local tok t need_flag flagged
  git_split "$1" || return 0
  while :; do
    named_target_scan
    need_flag=-1
    case "$GV_VERB" in
      update-ref|symbolic-ref) need_flag=0 ;;
      push|branch) need_flag=1 ;;
      # A replace ref rewrites what every reader of an object sees, house.json on HEAD
      # included. Listing them is refused with it: ask `git cat-file` instead.
      replace) floor_deny "git replace" ;;
    esac
    if [[ "$need_flag" -ge 0 ]]; then
      flagged=0
      while IFS= read -r tok; do
        case "$tok" in
          # A push that deletes: pre-push has no diff to read there. A force-push is
          # its to refuse. On `git branch`, the movers count.
          -d|--delete) if [[ "$GV_VERB" == push ]]; then flagged=1; fi; continue ;;
          -f|-M|-m|--force|--move)
            if [[ "$GV_VERB" == branch ]]; then flagged=1; fi
            continue ;;
          -*) continue ;;
        esac
        # A remote-tracking ref is a target too: the floor reads it as proof that the
        # remote has a commit. refs/replace/<sha> is `git replace` spelled out.
        t="$tok"
        case "$t" in
          refs/replace/*|replace/*) floor_deny "git $GV_VERB on '$tok'" ;;
          refs/remotes/*) t="${t#refs/remotes/}"; t="${t#*/}" ;;
          *) t="${t#refs/heads/}"; t="${t#heads/}" ;;
        esac
        if [[ "$need_flag" -eq 0 || "$flagged" -eq 1 ]] && is_protected_branch "$t"; then
          floor_deny "git $GV_VERB on '$t'"
        fi
      done <<<"$GV_ARGS"
    fi
    git_next || break
  done
  return 0
}

# A branch-moving command whose repository is named rather than entered is refused
# in every floor state. A git directory and a work tree named apart are no checkout
# this hook could check: core.hooksPath, house.json and the branch can each come from
# a different place. A commit or push may name one with `-C <dir>`, unless it is
# computed, missing or bare (a bare one has no house.json and no floor).
named_target_scan() {
  local d
  moves_branch "$GV_VERB" || [[ "$GV_VERB" == send-pack ]] || return 0
  if [[ -n "$GV_ENV" ]]; then
    deny "Refusing 'git $GV_VERB' with '$GV_ENV': the target of an environment-named repository is not checked (its git directory, work tree, house.json and core.hooksPath can each point somewhere else). Run the command from inside that checkout."
  fi
  case "$GV_VERB" in commit|push|send-pack) ;; *) return 0 ;; esac
  while IFS= read -r d; do
    [[ -n "$d" ]] || continue
    d="${d//$SPACE/ }"
    if ! path_is_literal "$d"; then
      deny "Refusing 'git $GV_VERB' with a computed git target ('$d'): this hook cannot tell which checkout it lands in, and a directory the shell builds has no floor it can verify. Use a literal path, or run the command from that checkout."
    fi
    case "$d" in '~'*) d="$HOME${d#\~}" ;; esac
    case "$d" in /*) ;; *) d="$payload_cwd/$d" ;; esac
    if [[ ! -d "$d" ]]; then
      deny "Refusing 'git $GV_VERB' at '$d': that directory does not exist, so this hook cannot check the branch policy or the git-hook floor there."
    fi
    if [[ "$(trap - ERR; git -C "$d" rev-parse --is-bare-repository 2>/dev/null || true)" == true ]]; then
      deny "Refusing 'git $GV_VERB' at '$d': it is a bare repository, which has no working tree, no house.json and no git-hook floor, so nothing there enforces the branch policy. Push from a checkout, or fix it on the remote with a ruleset."
    fi
  done <<<"$GV_DIRS"
  return 0
}

# ── Is the floor intact and armed in this checkout? ──────────────────────
# Read from the checkout, never from the command. core.hooksPath through `git config
# --get`, which follows an include. FLOOR_REASON is the first thing that failed, which
# picks the remedy.
FLOOR_REASON=''
# reference-transaction, the one hook that sees a merge, rebase, amend, reset or
# update-ref, arrived in git 2.28. On an older git the reader stays on.
GIT_VER=unknown
git_version_ok() {
  [[ "$(trap - ERR; git --version 2>/dev/null || true)" =~ ([0-9]+)\.([0-9]+) ]] || return 1
  GIT_VER="${BASH_REMATCH[0]}"
  (( BASH_REMATCH[1] > 2 || (BASH_REMATCH[1] == 2 && BASH_REMATCH[2] >= 28) ))
}
# True when .githooks in the owner's HEAD is the same tree as on the remote-tracking
# default branch: a merged pull request put it there. The first of the three refs
# that exists decides.
floor_is_merged() {
  local ref ours theirs
  ours=$(trap - ERR; git --no-replace-objects -C "$owner" rev-parse --verify --quiet HEAD:.githooks 2>/dev/null || true)
  for ref in HEAD main master; do
    ref="refs/remotes/origin/$ref"
    git --no-replace-objects -C "$owner" rev-parse --verify --quiet "$ref^{commit}" >/dev/null 2>&1 || continue
    theirs=$(trap - ERR; git --no-replace-objects -C "$owner" rev-parse --verify --quiet "$ref:.githooks" 2>/dev/null || true)
    [[ -n "$ours" && "$ours" == "$theirs" ]]
    return
  done
  return 1
}
floor_is_armed() {
  local hp resolved owner rel st rc differs=0
  FLOOR_REASON='unset'
  hp=$(trap - ERR; git "${git_dir_arg[@]}" config --get core.hooksPath 2>/dev/null || true)
  [[ -n "$hp" ]] || return 1
  case "$hp" in
    /*) resolved="$hp" ;;
    '~'*) resolved="$HOME${hp#\~}" ;;
    *) resolved="$toplevel/$hp" ;;
  esac
  # -ef, because git reports a path with its symlinks resolved (/private/var on macOS).
  owner="$toplevel"
  if ! [[ "$resolved" -ef "$owner/.githooks" ]]; then
    owner="$MAIN_ROOT"
    if ! [[ "$resolved" -ef "$owner/.githooks" ]]; then
      # A directory that is gone runs no hooks; one that is there is another tool's.
      [[ ! -d "$resolved" ]] || FLOOR_REASON='hookspath'
      return 1
    fi
  fi
  FLOOR_REASON='files'
  [[ -d "$FLOOR_SRC" ]] || return 1
  # Without cmp every comparison fails, and the floor reads as not armed.
  for rel in $FLOOR_RELPATHS; do
    [[ -x "$resolved/$rel" ]] || return 1
    rc=0; cmp -s "$resolved/$rel" "$FLOOR_SRC/$rel" || rc=$?
    # 1 means the bytes differ; anything else is a comparison that never ran.
    if [[ "$rc" -eq 1 ]]; then differs=1; elif [[ "$rc" -ne 0 ]]; then return 1; fi
  done
  # The folder is what a PR reviewed: nothing edited, deleted, replaced by a symlink
  # or added, a file an ignore rule hides included, since the dispatchers run
  # whatever is in it. To change a hook, use a checkout you do not commit from.
  st=$(trap - ERR; git -C "$owner" status --porcelain --ignored --untracked-files=all -- .githooks 2>/dev/null) || return 1
  [[ -z "$st" ]] || return 1
  # Whole and committed, but not the installed plugin's copy, as in every adopter
  # between a plugin update and its sync: armed when a merge vouches for the bytes,
  # and otherwise not confirmed, though not broken either (#913).
  if [[ "$differs" -eq 1 ]]; then
    FLOOR_REASON='copies'
    floor_is_merged || return 1
  fi
  # Last, since it is the one failure a re-render cannot fix.
  FLOOR_REASON='gitversion'
  git_version_ok || return 1
  FLOOR_REASON=''
  return 0
}
# A checkout whose core.hooksPath is unset, or names a .githooks folder that is gone,
# is armed here, when the command would move a branch and starts in that checkout. Not
# another one it names: a clone that is only read must not get its hooks switched on.
# The arming script refuses to overwrite another
# tool's hooks, and says what it did to nobody, since this hook's output is its
# decision. Then the floor is read again, once.
floor_is_armed_now() {
  if floor_is_armed; then return 0; fi
  [[ "$FLOOR_REASON" == unset && "$MOVES" -eq 1 && "$STARTS_HERE" -eq 1 && -f "$SELF_DIR/arm-git-hooks.sh" ]] || return 1
  bash "$SELF_DIR/arm-git-hooks.sh" --repo "$MAIN_ROOT" </dev/null >/dev/null 2>&1 || true
  floor_is_armed
}
# What every refusal of unarmed_scan ends with: the two ways on, with the command.
set_arm_suffix() {
  local render="node ${SELF_DIR%/*}/scripts/house render --apply --repo \"$MAIN_ROOT\""
  arm_suffix=" If the command is for another checkout, run it as its own command from there."
  case "$FLOOR_REASON" in
    gitversion)
      arm_suffix+=" git $GIT_VER has no reference-transaction hook, so the git-hook floor cannot cover history; upgrade git to 2.28 or newer." ;;
    files)
      arm_suffix+=" The git-hook floor is armed but not intact here: one of its files is missing, not executable, edited, or not committed yet, or an extra file (a .DS_Store, say) is in .githooks, so git is not enforcing the policy. Restore and commit it: $render (house doctor reports what is wrong with it)." ;;
    copies)
      arm_suffix+=" The git-hook floor's files here differ from the installed house plugin's copy and from .githooks on the remote's default branch, so this hook cannot confirm it; git may well be enforcing the policy. They count once merged there, with the main checkout fetched and up to date. If the hooks are newer than the plugin, update the plugin; if they are older, run: $render" ;;
    *)
      arm_suffix+=" The git-hook floor is not armed in this checkout. Set it up, then commit .githooks: $render. Where another tool owns core.hooksPath or .git/hooks, arming it is the user's to decide: git config core.hooksPath \"$MAIN_ROOT/.githooks\"." ;;
  esac
}

# ── The refusals ─────────────────────────────────────────────────────────
# The text of an issue or a pull request sets these off too (#737, #972): the
# reader who ran no such command is told what to change.
QUOTED_TEXT_HINT="Text that only quotes this command, such as an issue, pull request or commit message body, trips this refusal too: put such a body in a file and pass it with the body-file flag (for example --body-file), so the command line does not carry it."

# The body of a configured alias is text the floor never sees: a `-c
# core.hooksPath=` or an `update-ref` in it runs before git reaches a ref. So the
# body behind each verb that is not git's own is looked up once, one level deep,
# and read with the scans a clause gets, in every adopted repo and floor state.
# A shell alias (`!...`) is a whole script and is refused instead.
alias_scans() {
  local verb body
  while IFS= read -r verb; do
    [[ -n "$verb" ]] || continue
    body=$(trap - ERR; git -C "$toplevel" config --get "alias.$verb" 2>/dev/null || true)
    [[ -n "$body" ]] || continue
    case "$body" in
      '!'*)
        deny "Refusing 'git $verb': alias.$verb is a shell alias ($body), which is a script this hook cannot read and the git-hook floor never sees as text. Run the commands it stands for directly." ;;
    esac
    body="${body//[\'\"]/}"
    case " $body " in
      *[[:space:]]send-pack[[:space:]]*)
        [[ "$branch_policy" == direct || "$github_module" == off ]] || send_pack_deny ;;
    esac
    disable_scan "git $body"
    git_scan "git $body"
  done <<<"$VERBS_UNKNOWN"
  return 0
}
# git runs no hook for send-pack: pre-push runs for `git push` and nothing else
# (#945). Refused where the word follows a `git` in a clause, `git grep
# send-pack` included.
send_pack_deny() {
  deny "Refusing 'git send-pack': git runs no hook for it (pre-push runs only for git push), so the git-hook floor, armed or not, cannot see the refs it moves (house.json at $toplevel). Use git push and name the branch."
}
worktree_create_deny() {
  deny "Refusing '$CREATES': the main checkout is the one every peer session and the user hold. Branch in a worktree: enter one through the harness's worktree tool (inside the Bash sandbox a manual \`git worktree add\` fails read-only), or run: git worktree add -b <branch> <path> origin/<default>. ${QUOTED_TEXT_HINT} (house rule: treat git state as shared across sessions)"
}

# ── The strict reader, only where the floor is not armed ─────────────────
# It reads the command once and refuses what it cannot read. Nothing in it
# matches a clause to a directory: every branch-moving command counts for every
# checkout in the set.
unarmed_scan() {
  local clause verb on='' where='' name dir="$DIR_UNREAD"
  if [[ -n "$dir" && "$MOVES" -eq 1 ]]; then
    # The clause split turned `$(` into `$ `: say it was a substitution.
    case "$dir" in *'$') dir+='(...)' ;; esac
    deny "Refusing a commit, push or history command beside a computed git target ('$dir'): this hook cannot tell which checkout the command lands in, and no git-hook floor it can verify stands behind it. Use a literal path, or run the command as its own command from that checkout. ${QUOTED_TEXT_HINT}${arm_suffix}"
  fi
  if [[ "$VERB_UNREAD" -eq 1 ]]; then unreadable_deny "a computed git verb"; fi
  while IFS= read -r verb; do
    [[ -z "$verb" ]] || unreadable_deny "the git verb '$verb', which is not one of git's own commands (an alias, or a typo)"
  done <<<"$VERBS_UNKNOWN"
  if is_protected_branch "$branch"; then on="$branch"; else
    while IFS= read -r name; do
      if is_protected_branch "$name"; then on="$name"; where=", which this command also switches to"; break; fi
    done <<<"$GOES_TO"
  fi
  while IFS= read -r clause; do
    case "$clause" in *git*) ;; *) continue ;; esac
    git_split "$clause" || continue
    while :; do
      case "$GV_VERB" in
        commit) [[ -z "$on" ]] || commit_decision ;;
        push) push_decision ;;
        merge|cherry-pick|revert|rebase|am|commit-tree)
          [[ -z "$on" ]] || deny "Refusing 'git $GV_VERB' on '$on'$where: it writes onto a protected branch. house.json at $toplevel requires a feature branch and a PR for this repo. ${QUOTED_TEXT_HINT}${arm_suffix}" ;;
      esac
      git_next || break
    done
  done <<<"$CLAUSES"
  return 0
}
unreadable_deny() {
  local floor='is not enforcing the policy in this checkout'
  [[ "$FLOOR_REASON" != copies ]] || floor='cannot be confirmed in this checkout'
  deny "Refusing $1: this hook cannot tell what it does to a protected branch, and the git-hook floor that would decide $floor. Aliases are never resolved here by design. ${QUOTED_TEXT_HINT}${arm_suffix}"
}
commit_decision() {
  local staged
  staged=$(trap - ERR; git "${git_dir_arg[@]}" diff --cached --name-only 2>/dev/null || true)
  if carve_out_satisfied "$staged"; then return 0; fi
  deny "Refusing to commit on '$on'$where: this branch needs a PR. house.json at $toplevel requires a feature branch and a PR for this repo. Work in a worktree: enter one through the harness's worktree tool (inside the Bash sandbox a manual \`git worktree add\` fails read-only), or run: git worktree add -b kind/short-name ../${toplevel##*/}-kind-short-name, in a separate call, then commit there and open a PR. ${QUOTED_TEXT_HINT}${carve_out_reason_suffix}${arm_suffix}"
}
# A push must name a remote and at least one refspec, in plain characters, with
# flags that take no value and redirections it knows. What the config would
# decide is refused.
push_decision() {
  local toks=() i n tok part words=0 bare='' conf
  local tail="(house.json at $toplevel). Name the feature branch, as in git push -u origin <branch>, in a call of its own. ${QUOTED_TEXT_HINT}${arm_suffix}"
  if [[ "$GV_CONF" -eq 1 ]]; then
    deny "Refusing a push with config on the command line: a '-c' can send it to a protected branch $tail"
  fi
  tokens "$GV_ARGS"; n="${#toks[@]}"
  for ((i = 0; i < n; i++)); do
    tok="${toks[$i]}"
    case "$tok" in
      '2>&1'|'>/dev/null'|'2>/dev/null'|'&>/dev/null') continue ;;
      '>'|'>>')
        i=$((i + 1))
        if [[ "$i" -lt "$n" && "${toks[$i]}" =~ ^[A-Za-z0-9_./~][A-Za-z0-9_./~+-]*$ ]]; then continue; fi
        deny "Refusing a push with a redirection this hook cannot read: '$tok' $tail" ;;
      -u|--set-upstream|-f|--force|--force-with-lease|--force-if-includes|--tags|--follow-tags|-d|--delete) continue ;;
      -q|--quiet|-v|--verbose|-n|--dry-run|--porcelain|--progress|--no-progress|--atomic|--thin|--no-thin|-4|--ipv4|-6|--ipv6) continue ;;
      -*) deny "Refusing a push with '$tok': this hook knows only the common flags that take no value, so it cannot tell what this one moves $tail" ;;
    esac
    if ! [[ "$tok" =~ ^[A-Za-z0-9_./:@~^+-]+$ ]]; then
      deny "Refusing a push: '$tok' is not a literal refspec, remote or redirection this hook can read $tail"
    fi
    words=$((words + 1))
    [[ "$words" -gt 1 ]] || continue
    case "$tok" in
      *:*) ;;
      *)
        bare="$tok"
        # A revision suffix still names the commit, and git resolves `head` where
        # the filesystem ignores case (#850).
        case "${tok#+}" in
          [Hh][Ee][Aa][Dd]|@|[Hh][Ee][Aa][Dd][~^]*|@[~^]*)
            if is_protected_branch "$branch"; then
              deny "Refusing a push of '$tok' from protected branch '$branch': it names the branch you are on, so it moves '$branch' $tail"
            fi ;;
        esac ;;
    esac
    # shellcheck disable=SC2086 # deliberate split of a colon-joined refspec
    for part in ${tok//:/ }; do
      part="${part#+}"; part="${part#refs/heads/}"; part="${part#heads/}"
      if is_protected_branch "$part"; then
        deny "Refusing: this push targets protected branch '$part' directly $tail"
      fi
    done
  done
  if [[ "$words" -lt 2 ]]; then
    deny "Refusing a push with no refspec: push.default and remote.*.push decide what moves, and this hook does not read them $tail"
  fi
  # git sends a refspec with no `:` where remote.<name>.push maps it, whichever
  # remote is named (#875), or where the branch's upstream says (#899).
  [[ -n "$bare" ]] || return 0
  conf=$(trap - ERR; git "${git_dir_arg[@]}" config --get-regexp '^(remote\..*\.push|push\.default)$' 2>/dev/null || true)
  while IFS= read -r tok; do
    case "$tok" in
      remote.*|'push.default upstream'|'push.default tracking')
        deny "Refusing a push of '$bare' with no destination: ${tok%% *} is set, so git can send it to a protected branch. Name the destination as <branch>:<branch> (a tag as <tag>:<tag>; delete with git push <remote> :<branch>) $tail" ;;
    esac
  done <<<"$conf"
  return 0
}

# ── The order the refusals are asked in ──────────────────────────────────
# What is refused in ANY repo that has adopted house, over the whole command,
# whichever directory each clause runs in and whatever branchPolicy says: these
# are the ways to turn the floor off, and a repo on `direct` today is one merged
# PR away from `pr`. A file written by heredoc is hundreds of clauses that name no
# git, so the loop passes over one that lacks every text its scans act on. That
# test must stay wider than what the scans read.
run_early_scans() {
  local clause
  while IFS= read -r clause; do
    case "$clause" in
      *git*|*--no-veri*|*--config-env*|*--exec-path*|*GIT_*|*HUSKY=0*|*LEFTHOOK=0*|*commit*|\
      *[hH][oO][oO][kK]*|*[iI][nN][cC][lL][uU][dD][eE]*|*.[gG][iI][tT]*) ;;
      *) continue ;;
    esac
    disable_scan "$clause"
    git_scan "$clause"
  done <<<"$CLAUSES"
  alias_scans
}
# What the policy speaks to. In a payload cwd the command does not touch (`cwd`)
# only what is refused in every checkout counts.
run_branch_scans() {
  local in_set=0
  if [[ "$1" == set ]]; then in_set=1; fi
  if [[ "$in_set" -eq 1 && -n "$CREATES" && "$MAIN_ROOT" == "$toplevel" ]]; then worktree_create_deny; fi
  # The github module off in house.json stands down what is left, not the
  # workspace rule above (ADR 0017).
  [[ "$github_module" != off ]] || return 0
  [[ "$SEND_PACK" -eq 0 ]] || send_pack_deny
  [[ "$in_set" -eq 1 ]] || return 0
  # Nothing here for a floor to decide, so it costs nothing to read.
  [[ "$MOVES" -eq 1 || "$VERB_UNREAD" -eq 1 || -n "$VERBS_UNKNOWN" ]] || return 0
  if floor_is_armed_now; then return 0; fi
  set_arm_suffix
  unarmed_scan
}

# ── A target of a file or MCP tool ───────────────────────────────────────
# Every path under .githooks/ is refused, not only the vendored ones: the files the
# repo owns there run in the same dispatchers. Asked once the repo that holds
# directory $2 is known to be adopted; $1 is the letter the payload pass gave.
decide_target() {
  local change="Change a hook through a PR from a checkout you do not commit from; house render --apply restores the vendored ones only while the github module is on, and house doctor reports what is wrong."
  case "$1" in
    x) deny "Refusing this tool call: its payload could not be parsed as a tool call (empty or malformed JSON, or a Bash or Monitor command that is not a string), so this hook cannot tell which tool it is or whether it disables the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Retry the call; if it keeps failing, report the payload the harness sent." ;;
    n) deny "Refusing this $tool_name call: its payload names no path (file_path, or notebook_path for NotebookEdit, is missing, empty, or not a string), so this hook cannot tell whether it writes into the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Retry with the target given as a path string." ;;
    u) deny "Refusing this $tool_name call: it names git's per-user config, which can set core.hooksPath or define an alias for every repository on this machine, including this one (house.json at $toplevel). Nothing in the repo would show the change. Set what you need with an explicit git config command in the repo, or ask house doctor what the floor reads." ;;
    # A folder deeper in the repo, such as a test fixture, is no floor. -ef, since
    # git reports a path with its symlinks resolved (/private/var on macOS).
    p) [[ "$2" -ef "$toplevel" ]] || return 0 ;;
  esac
  deny "Refusing this $tool_name call: it names a path in .githooks or .git, the git-hook floor that enforces this repo's branch policy or the git directory it is wired in (house.json at $toplevel). $change If an MCP call only carries text that mentions such a path, word it without the path."
}

# ── Deciding one checkout ────────────────────────────────────────────────
MAIN_ROOT=''
SEEN=$'\n'   # the checkouts a command has been decided for
# decide_for_target <dir> <why>: for a command, why is `set` or `cwd` (a payload cwd
# the command does not touch); for a target, its letter.
decide_for_target() {
  local probe rest common
  # Disarmed while resolving: no repo and no house.json fail open by design, and
  # the trap armed by an earlier target must not turn that into a crash-deny.
  trap - ERR
  # Three lines in a checkout, two inside a git directory, none outside a repo
  # (an unborn HEAD prints "HEAD" and exits non-zero, which is fine).
  git_dir_arg=(-C "$1")
  probe=$(trap - ERR; git "${git_dir_arg[@]}" rev-parse --show-toplevel --git-common-dir --abbrev-ref HEAD 2>/dev/null || true)
  case "$probe" in *$'\n'*$'\n'*) ;; *) return 0 ;; esac
  toplevel="${probe%%$'\n'*}"; rest="${probe#*$'\n'}"
  common="${rest%%$'\n'*}"; branch="${rest#*$'\n'}"
  [[ -n "$toplevel" ]] || return 0
  if [[ "$MODE" == bash ]]; then
    case "$SEEN" in *$'\n'"$toplevel"$'\n'*) return 0 ;; esac
    SEEN+="$toplevel"$'\n'
  fi

  # A linked worktree shares one config and one .githooks with the checkout that made
  # it. git reports an absolute common dir exactly then.
  MAIN_ROOT="$toplevel"
  case "$common" in
    /*/.git) if [[ -d "${common%/.git}" ]]; then MAIN_ROOT="${common%/.git}"; fi ;;
  esac

  # POLICY: house.json as it is on HEAD, not as the working tree has it, so an edit
  # counts once it has landed on the branch through a PR. The working tree is read
  # only where HEAD has none, a repo adopting house. --no-replace-objects, because a
  # replace ref rewrites what `git show` returns without touching a branch.
  local house_json='' house_src="HEAD:house.json"
  house_json=$(trap - ERR; git --no-replace-objects "${git_dir_arg[@]}" show HEAD:house.json 2>/dev/null || true)
  if [[ -n "$house_json" ]]; then
    :
  elif [[ -f "$toplevel/house.json" ]]; then
    house_src="$toplevel/house.json (HEAD carries none yet)"
    house_json=$(trap - ERR; cat "$toplevel/house.json" 2>/dev/null || true)
  else
    # Absent means the repo has not adopted house (ADR 0002).
    return 0
  fi
  [[ -n "$house_json" ]] || return 0

  # One jq pass for the manifest, each field behind a record-separator line. One that
  # cannot be read is a refusal, since a house.json means the repo has adopted house. The
  # module's switch is `off` only for the literal false (ADR 0017). A string with a
  # control character, which could move a line into another field, is unreadable, and so
  # is a file that is not exactly one JSON document.
  local parsed ln section=0
  if ! parsed=$(printf '%s' "$house_json" | jq -rs '
        def one: tostring | if test("[[:cntrl:]]") then error("control character") else . end;
        if length != 1 then error("not one JSON document") else .[0] end
        | (if (try (.modules.github.enabled == false) catch false) then "off" else "on" end), "\u001e",
          ((.branchPolicy // "pr") | one), "\u001e",
          ((.protectedBranches // ["master","main"])[] | one), "\u001e",
          ((.carveOuts // [])[] | one)' 2>/dev/null); then
    deny "house.json ($house_src) cannot be read as the branch policy, so this hook cannot tell a safe command from a dangerous one. Refusing rather than guessing. Fix house.json (node .house/check.mjs names the error), then retry."
  fi
  branch_policy='pr'; protected_list=''; carve_outs=''; github_module='on'; IGNORECASE=''
  while IFS= read -r ln; do
    if [[ "$ln" == $'\x1e' ]]; then section=$((section + 1)); continue; fi
    case "$section" in
      0) [[ "$ln" != off ]] || github_module='off' ;;
      1) branch_policy="$ln" ;;
      2) protected_list+="$ln"$'\n' ;;
      *) carve_outs+="$ln"$'\n' ;;
    esac
  done <<<"$parsed"
  [[ -n "$protected_list" ]] || protected_list=$'master\nmain'

  # From here an unexpected failure denies. Every command substitution below disarms the
  # trap in its own subshell, or a failing git lookup would print the refusal into a
  # variable. The EXIT trap stays armed for the rest of the run.
  trap crashed ERR
  trap crashed_on_exit EXIT

  carve_out_reason_suffix=""
  if [[ -n "$carve_outs" ]]; then
    carve_out_reason_suffix="${carve_outs%$'\n'}"
    carve_out_reason_suffix=" (paths matching a house.json carveOuts glob are exempt: ${carve_out_reason_suffix//$'\n'/ })"
  fi
  arm_suffix=''

  # TEST HOOK ONLY: a planted failure, for the ERR trap's refusal.
  if [[ "${HOUSE_TEST_CRASH:-}" == "1" ]]; then
    false
  fi

  # In any adopted repo, `direct` included: who may move a branch is no reason to let a
  # session unarm the floor.
  if [[ "$MODE" != bash ]]; then decide_target "$2" "$1"; return 0; fi
  run_early_scans

  # The rest is what the policy speaks to. A repo-local guard changes nothing (ADR 0020).
  [[ "$branch_policy" != direct ]] || return 0
  run_branch_scans "$2"
  return 0
}

# ── Decide ───────────────────────────────────────────────────────────────
if [[ "$MODE" == targets ]]; then
  while IFS= read -r target; do decide_for_target "${target:1}" "${target:0:1}"; done <<<"$targets"
  exit 0
fi
# Each checkout in the set once, and the payload cwd last where the command does not
# touch it, for what is refused in every one.
decide_command() {
  local i
  # Before any repo is known, so a reader that fails refuses everywhere.
  trap crashed ERR
  trap crashed_on_exit EXIT
  read_command
  for ((i = CWD_APART; i < ${#DIRS[@]}; i++)); do
    STARTS_HERE=$((i == 0))
    decide_for_target "${DIRS[$i]}" set
  done
  phys_of "$payload_cwd"
  decide_for_target "$PHYS" cwd
}
decide_command

exit 0
