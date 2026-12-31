#!/usr/bin/env bash
# PreToolUse hook (Bash, Monitor, the file tools, and MCP tools whose name carries a
# write verb), and PreSkillShellCommand hook for a skill's inline command, in repos that
# have adopted house. ADR 0029 holds the design and what it lets through; ADR 0013 why
# the git hooks, not this one, enforce the branch policy.
#
# It stops an agent's accidents. A spelling only someone trying to get past it would
# type is out of scope: it gets a line in ADR 0029, never code here.
#
# Refused in every adopted repo, whatever its policy and floor: what turns the git-hook
# floor off (disable_scan, decide_target), plumbing that moves a protected branch
# (git_scan, alias_scans), and a commit, push or history command aimed at a repository
# this cannot check (named_target_scan).
# Refused unless branchPolicy is `direct`: making a branch in the main checkout, git
# send-pack, and, only where the floor is not armed, what unarmed_scan cannot read as
# safe. Where it is armed (floor_is_armed), git's own hooks decide that.
#
# The policy is house.json as HEAD has it; the working tree counts only where HEAD has
# none.
#
# Fails OPEN (exit 0, no output) for a tool it does not decide, a command that names no
# git or hook, and a target outside a git repo or with no house.json (ADR 0002).
# Fails CLOSED (deny), in any repo, without jq or when bash cannot write a temporary file;
# and on a payload or a house.json it cannot read, and on any internal failure (the ERR
# and EXIT traps). hooks.json's onFailure blocks what never got to decide, a timeout
# included (ADR 0018).
#
# Bash 3.2 and BSD tools (macOS): no associative arrays, no `mapfile`.
#
# `-E`: without it `trap ... ERR` does not reach into functions. No `-e`: a stray
# failure before the trap is armed fails open. `-f`: a word such as `m?ster` must not
# expand against the hook's own cwd.
set -Euf -o pipefail

payload=$(cat)

# A refusal for when jq or a temporary file may be what is missing: hand-written JSON, so
# the reason holds no quote or backslash, and by printf, since bash keeps a here-document
# in such a file.
plain_deny() {
  printf '{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "%s"
  }
}
' "$1"
  exit 0
}
if ! command -v jq >/dev/null 2>&1; then
  plain_deny "This hook could not find jq, so it cannot parse the tool call to check whether it disables the git-hook floor or targets a protected branch. Refusing until jq is installed, rather than letting commands through unchecked. Install jq: 'brew install jq' (macOS) or 'apt-get install jq' (Debian/Ubuntu), then retry."
fi
# When bash cannot write that file, a loop over a here-string never runs, and every scan
# below would find nothing to refuse (#1098). Asked with the payload, since bash 5.1 and
# newer use a file only for a long text, and little that is read below is longer: the
# targets of an MCP call that lists many `~/` paths, each with $HOME put in, can be.
if ! { : <<<"$payload"; } 2>/dev/null; then
  plain_deny "This hook could not check the tool call: bash could not write a temporary file, which it needs to read one. A full disk or a read-only temporary folder is the usual cause. Refusing rather than letting commands through unchecked. The user has to free some space from their own shell, since this refusal meets every command here; then retry."
fi

# With builtins: each process this hook starts is latency on every call.
_self="${BASH_SOURCE[0]:-$0}"
case "$_self" in
  /*/*|[!/]*/*) _self_dir="${_self%/*}" ;;
  /*) _self_dir=/ ;;
  *) _self_dir=. ;;
esac
SELF_DIR=$(cd "$_self_dir" >/dev/null 2>&1 && pwd || echo '')
FLOOR_SRC="$SELF_DIR/../modules/github/files/githooks"
# The seven vendored floor files, as in the github module's files[] and the checker's
# GUARD_FLOOR_FILES: change all three together.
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

# One jq pass, one line a field, with a one-character prefix so an empty value still
# holds its line: tool, event, cwd. What is left is the command, or for the other tools
# the targets, one a line: a letter that says why, then a directory.
#   x  a Bash or Monitor command that is not a string (a Monitor call with no command
#      is a WebSocket watch)
#   n  a file tool with no path
#   u  a write to git's per-user config; the directory is the cwd
#   p  a file tool's path with a .git or .githooks component; the directory holds it
#   m  the same in any one-line string or key of an MCP tool that writes, but a web
#      link. A relative path there has an unknown base, so the cwd stands for it.
# Paths are read as text, in any letter case, since on macOS .GITHOOKS is .githooks.
# The first test of an m string keeps all that target can match, `~/` included since $HOME
# goes in there, and spares the rest its sub: thousands of .gitkeep paths cost seconds.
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
        | select(test("(\\.|%2e)git(hooks)?(/|%2f|$)|\\.gitconfig$|git/config$|~/"; "i")
            and test("(\\.|%2e)git|git/config"; "i") and (test("[\n\r]") | not))
        | sub("^file:(//[^/]*)?"; ""; "i") | select(contains("://") | not) | sub("^~(?=/)"; env.HOME // "~") | target("m")]
      | unique[]
    else empty end' <<<"$payload" 2>/dev/null) || payload_fields=''
# Valid JSON that is not an object is no payload, and passes. Anything else unreadable
# is refused where the hook itself runs.
if [[ -z "$payload_fields" ]]; then
  _trim="${payload//[[:space:]]/}"
  if [[ -n "$_trim" ]] && jq -e 'type != "object"' <<<"$payload" >/dev/null 2>&1; then exit 0; fi
  payload_fields=$'t\nePreToolUse\nw'"$PWD"$'\nx'"$PWD"
fi
# On a long text bash 3.2 matches and cuts several times faster in the C locale. A function
# sets it only where that reads the same: literal ASCII patterns and sets such as [hH], on
# the valid UTF-8 jq prints. A range, a [[:class:]] or nocasematch would not.
split_payload() {
  local LC_ALL=C
  { IFS= read -r tool_name; IFS= read -r hook_event; IFS= read -r payload_cwd; } <<<"$payload_fields"
  targets="${payload_fields#*$'\n'*$'\n'}"
  case "$targets" in *$'\n'*) targets="${targets#*$'\n'}" ;; *) exit 0 ;; esac
  tool_name="${tool_name#t}"; hook_event="${hook_event#e}"; payload_cwd="${payload_cwd#w}"
  cmd=''
  case "$targets" in c*) MODE=bash; cmd="${targets#c}" ;; *) MODE=targets ;; esac
}
split_payload

# On stdin, because Linux refuses an argument over 128 KB. The hand-written denies say
# PreToolUse, which blocks a skill's command too.
deny() {
  printf '%s' "$1" | jq -Rs --arg ev "$hook_event" '{hookSpecificOutput: {hookEventName: $ev,
    permissionDecision: "deny", permissionDecisionReason: .}}'
  exit 0
}

# shellcheck disable=SC2329 # invoked indirectly via `trap crashed ERR`
crashed() {
  trap - ERR EXIT
  plain_deny "house guard internal error in plugins/house/hooks/no-direct-master.sh; refusing rather than guessing. This is a bug in the guard, not a policy refusal: report the command that hit it."
}

# A fatal shell error (an unset variable) exits non-zero without firing ERR, which the
# harness reads as no objection. Every deliberate exit here is 0.
# shellcheck disable=SC2329 # invoked indirectly via `trap crashed_on_exit EXIT`
crashed_on_exit() {
  [[ "$?" -eq 0 ]] || crashed
}

# ── Text preparation ─────────────────────────────────────────────────────
# Errs toward leaving text in: that can only cost a refusal, and text wrongly removed
# hides a command.
#   - a whole-line comment goes, unless it holds a quote or a backslash or follows a
#     line ending in a backslash
#   - a backslash goes as the shell reads it
#   - a message value goes (-m, --message, -F, --file), unless it holds a `$` or a
#     backtick, which is code; a `"$(cat <<'EOF' ... EOF)"` is text and goes. The flag
#     must start a word, and a bare value ends at a separator or a redirect. `git branch
#     -m` is a rename, so it becomes the equal `-M` first.
#   - a space in the path after cd, pushd or -C becomes a character that splits no word,
#     which add_path turns back
#   - quote characters go, and the `$` of a `$'...'`
# One sed over one line, newlines as SOH: `${cmd//...}` is quadratic on bash 3.2.
SPACE=$'\x03'
prepare_text() {
  local nl=$'\x01' end=$'\x02' b='[[:space:]]' w='[^[:space:];|&' f here text dir p LC_ALL=C
  w+="$nl]"
  f="(^|[[:space:]$nl])(-[aqs]*m|--message|-F|--file)=?$b*"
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
  # The x proves that no pipe died and cut the command short.
  [[ "$text" == *x ]] || crashed
  text="${text%x}"; cmd="${text%$'\n'}"
}
if [[ "$MODE" == bash ]]; then
  # Asked before the text costs a process and again after: `gi\t` is git.
  names_git() {
    local LC_ALL=C
    case "$cmd" in *[gG][iI][tT]*|*[hH][oO][oO][kK]*|*HUSKY*|*LEFTHOOK*) return 0 ;; esac
    return 1
  }
  case "$cmd" in *\\*) ;; *) names_git || exit 0 ;; esac
  prepare_text
  names_git || exit 0
fi

# One clause per line, split on every shell separator. Parentheses and backticks become
# spaces: a break there would move the rest of a command out of its clause. LC_ALL=C,
# since a byte that is not UTF-8 stops sed in a UTF-8 locale. `trap - ERR` here and in
# every substitution: the refusal must come from this shell, not land in the variable.
CLAUSES=''
split_clauses() {
  local nl=$'\\\n' soh=$'\x01'
  # The `&` of `>&` (2>&1) is no separator, so it is hidden and restored.
  CLAUSES=$(trap - ERR; printf '%s' "$1" | LC_ALL=C sed \
      -e "s/>&/>$soh/g; s/||/$nl/g; s/|&/$nl/g; s/&&/$nl/g; s/;/$nl/g; s/&/$nl/g; s/|/$nl/g" \
      -e "s/[()\`]/ /g" -e "s/$soh/\\&/g")
}

# ── Shared predicates (the checker mirrors these definitions) ────────────
# In any case where core.ignorecase is true: there both names are one ref. No
# here-string, since a push asks this for each part of each word.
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

# Reads NUL-ended paths on stdin: true only when there is one and every one matches a
# carve-out glob, where `*` crosses `/`.
carve_out_satisfied() {
  local path glob seen=0
  while IFS= read -r -d '' path; do
    seen=1
    while IFS= read -r glob; do
      [[ -n "$glob" ]] || continue
      # shellcheck disable=SC2254 # $glob is a house.json pattern
      case "$path" in $glob) continue 2 ;; esac
    done <<<"$carve_outs"
    return 1
  done
  [[ "$seen" -eq 1 ]]
}
# True when what is staged touches carve-out paths and nothing else; false when git fails,
# also partway through its list (pipefail). house_only_carve_outs in the floor's
# house-lib.sh says why it is this command, which also ignores diff.relative: `git diff`
# lists only the folder the command runs in there. `trap - ERR` in both halves, so that
# neither can answer for this shell with a refusal and exit 0.
staged_only_carve_outs() {
  local base
  [[ -n "$carve_outs" ]] || return 1
  base=$(trap - ERR; git -C "$toplevel" rev-parse --verify --quiet HEAD 2>/dev/null ||
    git -C "$toplevel" hash-object -t tree /dev/null 2>/dev/null) || return 1
  { trap - ERR; git -C "$toplevel" --no-replace-objects diff-index -r --cached -z --name-only --no-renames \
      --ignore-submodules=none --ita-invisible-in-index "$base" -- 2>/dev/null; } |
    { trap - ERR; carve_out_satisfied; }
}

# ── Reading one clause ───────────────────────────────────────────────────
# Sets the caller's `toks` to the words of $1, nothing expanded (`-f` is on). No
# here-string, about a millisecond each on bash 3.2, and a long text is split in the C
# locale, which is faster and gives the same words.
tokens() {
  local s="$1" IFS=$' \t\n'
  if [[ -n "${s:4096:1}" ]]; then local LC_ALL=C; fi
  # shellcheck disable=SC2206 # the split is the point
  toks=($s)
}
# git_split TEXT reads its first git command: GV_VERB is the first word after `git` that
# is no global option, GV_ARGS the words after it and GV_DIRS the -C values, one a line,
# GV_CONF 1 when it carries a `-c`, and GV_ENV what names its git directory or work tree.
# Returns 1 when there is no git command (GV_BAD=0) or its verb is not a literal word
# (GV_BAD=1). git_next reads the one after it, as inside a substitution.
git_split() {
  local toks=() i=0 n tok LC_ALL=C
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
          # In one expansion: a loop that appends each word is slow on a long clause.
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

# The verbs that write a commit, a push or history.
moves_branch() {
  case "$1" in commit|push|merge|rebase|cherry-pick|revert|am|commit-tree) return 0 ;; esac
  return 1
}

# ── The checkouts a command may touch ────────────────────────────────────
# A SET, with no clause matched to a directory: the payload cwd, and every path after
# `cd`, `pushd` and `git -C` anywhere in the command, a relative one read from each
# directory already in the set. The payload cwd leaves it in two cases only, and never
# beside a path this cannot read: the command starts with a `cd` to a literal directory
# and holds no lone `&`, or every git command in it carries a literal `-C`.
path_is_literal() {
  case "$1" in ''|-|*'$'*|*'`'*|*'{'*|*'}'*|*'*'*|*'?'*|*'['*|*[\<\>]*) return 1 ;; esac
  return 0
}
DIRS=()          # the set, physical paths; [0] is where the command starts
CWD_APART=0      # 1 while DIRS[0] is the payload cwd and may leave the set
DIR_UNREAD=''    # the first path this cannot read: computed, `-`, popd, bare cd
MOVES=0          # a commit, push or history verb is present
VERB_UNREAD=0    # a git command whose verb is computed
VERBS_UNKNOWN='' # the verbs that are not git's own, one a line
SEND_PACK=0      # the word follows a `git`
CREATES=''       # the first checkout or switch that makes a branch
GOES_TO=''       # the branches a checkout or switch names, one a line
# Sets PHYS to directory $1 with its symlinks resolved, or to nothing when it cannot be
# entered. One inside a git directory stands for its checkout. No subshell, which would
# cost a fork each.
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
  # From here only: the regexes above name classes.
  local LC_ALL=C
  split_clauses "$cmd"
  while IFS= read -r clause; do
    case "$clause" in *git*|*cd*|*pushd*|*popd*) ;; *) continue ;; esac
    tokens "$clause"
    n="${#toks[@]}"; i=0; gits=0
    while [[ "$i" -lt "$n" ]]; do
      tok="${toks[$i]}"; i=$((i + 1))
      case "$tok" in
        cd|pushd)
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
      if [[ "$GIT_VERBS" != *" $GV_VERB "* ]]; then
        # Perhaps a piece of a path (`-C "/x/repo (1)" commit`): the real verb stands further
        # on, and that -C was not read.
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
}

# ── The disable list ─────────────────────────────────────────────────────
floor_deny() {
  local armed_hint=''
  # An agent that only wanted to know whether the floor is armed gets the way to ask.
  case "$1" in
    *[hH][oO][oO][kK][sS][pP][aA][tT][hH]*) armed_hint=' To check whether the floor is armed on this machine, run `node .house/check.mjs --floor-status`; it only reports.' ;;
  esac
  deny "Refusing '$1': it disables or moves the git-hook floor that enforces the branch policy in house.json. Commit on a feature branch and open a PR. This check reads the command's text and cannot tell data or a read from a write; if the command only carries text (a PR or issue body, a printf label), write that text to a file with the Write tool and pass the path (for example --body-file <path>); a command meant for the user goes in a fenced block for them to copy, not to the clipboard; anything else, give it to the user to run. Do not rephrase a real write.$armed_hint"
}
# Where a clause names no hooks key or floor path, disable_scan acts only on a word that
# holds one of these, so it passes over the words of a long clause that holds none. A new
# word there needs its text here.
names_refused_word() {
  local LC_ALL=C
  case "$1" in
    *--no-veri*|*--config-env*|*--exec-path*|*GIT_*|*HUSKY=0*|*LEFTHOOK=0*|*commit*) return 0 ;;
  esac
  return 1
}
# Fast feedback only: floor_is_armed reads the floor itself, so a disable this misses
# shows up there.
disable_scan() {
  local clause="$1" toks=() i n tok commit_seen=0 sed_seen=0 floorish=0 keyed=0
  local has_git_tok=0 read_only=0 t
  # In any case: macOS folds `.GITHOOKS`, and git folds config keys. An include can set
  # core.hooksPath from a file outside the repo.
  shopt -s nocasematch
  case "$clause" in *.githooks*|*.git/config*|*.git/hooks*) floorish=1 ;; esac
  case "$clause" in *hookspath*|*include.path*|*includeif*) keyed=1 ;; esac
  shopt -u nocasematch
  [[ "$keyed" -eq 1 || "$floorish" -eq 1 ]] || names_refused_word "$clause" || return 0
  tokens "$clause"
  n="${#toks[@]}"
  if [[ "$keyed" -eq 1 ]]; then
    # The keys count only where the clause runs git or assigns one with `=`, since prose can
    # name them.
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
      --no-veri|--no-verif|--no-verify|--config-env|--config-env=*|--exec-path|--exec-path=*|\
      GIT_CONFIG_*|GIT_EXEC_PATH|GIT_EXEC_PATH=*|HUSKY=0|LEFTHOOK=0) floor_deny "$tok" ;;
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
    # --no-verify's short form, in a cluster too.
    if [[ "$commit_seen" -eq 1 && "$tok" =~ ^-[A-Za-z]*n[A-Za-z]*$ ]]; then floor_deny "$tok"; fi
    # Reading the floor's files passes; a mutator in the same clause does not.
    if [[ "$floorish" -eq 1 ]]; then
      case "$tok" in
        rm|mv|cp|chmod|chflags|truncate|tee|install|ln) floor_deny "$tok" ;;
        sed) sed_seen=1 ;;
        -i|-i*) if [[ "$sed_seen" -eq 1 ]]; then floor_deny "sed -i"; fi ;;
        # The null device is never a hook file. Whole tokens: anything glued on is another.
        '2>&1'|'1>&2'|'>&2'|'>&1'|'2>/dev/null'|'>/dev/null'|'&>/dev/null') : ;;
        *'>'*) floor_deny "$tok" ;;
      esac
    fi
  done
  return 0
}
# True for a clause that is one git read of Claude Code's `/doctor prompt-audit`, which puts
# `-c core.hooksPath=/dev/null` on each (ADR 0029): the setting ends with that process, and
# none of these moves a ref. An allowlist of the words the audit types, so any other word
# leaves the clause to disable_scan. The config pattern stops at its first `|`, where
# split_clauses cut it. `--output`, `&>` and a backtick are looked for in the command as
# typed, since each can be gone from the clause.
audit_read() {
  local toks=() p='[A-Za-z0-9._/-]+' w='[A-Za-z0-9%._/][A-Za-z0-9%._/:,-]*' re
  case "$1" in *core.hooksPath=/dev/null*) ;; *) return 1 ;; esac
  case "$targets" in *--output*|*'&>'*|*'`'*) return 1 ;; esac
  re="^(GIT_DIR=($p|[$] mktemp -d) |GIT_WORK_TREE=$p |GIT_INDEX_FILE=/dev/null |GIT_NO_LAZY_FETCH=1 )*git"
  re+="( --no-pager| --attr-source=HEAD| -c (core[.](fsmonitor=|hooksPath=/dev/null|multiPackIndex=false|attributesFile=/dev/null)|log[.](follow|showSignature)=false))*"
  re+="( --version| config --file [$]PWD/$p --no-includes --name-only --get-regexp \\^ include"
  re+="| (log|blame)( -[0-9]+| --| --format=$w| --no-textconv| --no-ignore-revs-file| $w)*)( 2>/dev/null)?\$"
  tokens "$1"
  [[ "${toks[*]}" =~ $re ]]
}
# Plumbing that moves a protected branch, which no hook sees on a git older than 2.28.
# Deleting a local branch is not here: the remote still has it.
git_scan() {
  local tok t need_flag flagged
  git_split "$1" || return 0
  while :; do
    named_target_scan
    need_flag=-1
    case "$GV_VERB" in
      update-ref|symbolic-ref) need_flag=0 ;;
      push|branch) need_flag=1 ;;
      # A replace ref rewrites what every reader of an object sees, HEAD's house.json included.
      replace) floor_deny "git replace" ;;
    esac
    if [[ "$need_flag" -ge 0 ]]; then
      flagged=0
      while IFS= read -r tok; do
        case "$tok" in
          # A push that deletes: pre-push has no diff to read there. A force-push is its to
          # refuse.
          -d|--delete) if [[ "$GV_VERB" == push ]]; then flagged=1; fi; continue ;;
          -f|-M|-m|--force|--move)
            if [[ "$GV_VERB" == branch ]]; then flagged=1; fi
            continue ;;
          -*) continue ;;
        esac
        # A remote-tracking ref counts too: the floor reads it as proof that the remote has a
        # commit. refs/replace/<sha> is `git replace` spelled out.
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

# Refused in every floor state. Where a git directory and a work tree are named apart,
# core.hooksPath, house.json and the branch can each come from a different place. A
# commit or push may name a checkout with a literal `-C <dir>`.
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
# Read from the checkout, never from the command. FLOOR_REASON is the first thing that
# failed, which picks the remedy.
# reference-transaction arrived in git 2.28.
GIT_VER=unknown
git_version_ok() {
  [[ "$(trap - ERR; git --version 2>/dev/null || true)" =~ ([0-9]+)\.([0-9]+) ]] || return 1
  GIT_VER="${BASH_REMATCH[0]}"
  (( BASH_REMATCH[1] > 2 || (BASH_REMATCH[1] == 2 && BASH_REMATCH[2] >= 28) ))
}
# True when HEAD's .githooks is the tree on the remote-tracking default branch: a merged
# pull request put it there. The first of the three refs that exists decides.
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
      # A .githooks that is gone reads as unset; any other path is another tool's, there
      # or not (husky's folder is missing from a new worktree).
      [[ ! -d "$resolved" && "$hp" == *.githooks ]] || FLOOR_REASON='hookspath'
      return 1
    fi
  fi
  FLOOR_REASON='files'
  [[ -d "$FLOOR_SRC" ]] || return 1
  for rel in $FLOOR_RELPATHS; do
    [[ -x "$resolved/$rel" ]] || return 1
    rc=0; cmp -s "$resolved/$rel" "$FLOOR_SRC/$rel" || rc=$?
    # 1 means the bytes differ; anything else, a missing cmp included, never compared.
    if [[ "$rc" -eq 1 ]]; then differs=1; elif [[ "$rc" -ne 0 ]]; then return 1; fi
  done
  # Nothing edited, deleted, replaced or added, an ignored file included, since the
  # dispatchers run whatever is in the folder.
  st=$(trap - ERR; git -C "$owner" status --porcelain --ignored --untracked-files=all -- .githooks 2>/dev/null) || return 1
  [[ -z "$st" ]] || return 1
  # Not the installed plugin's copy, as in every adopter between a plugin update and its
  # sync: armed when a merge vouches for the bytes, otherwise not confirmed.
  if [[ "$differs" -eq 1 ]]; then
    FLOOR_REASON='copies'
    floor_is_merged || return 1
  fi
  # Last, since it is the one failure a re-render cannot fix.
  FLOOR_REASON='gitversion'
  git_version_ok
}
set_arm_suffix() {
  local render="node ${SELF_DIR%/*}/scripts/house render --apply --repo \"$MAIN_ROOT\""
  arm_suffix=" If the command is for another checkout, run it as its own command from there."
  # Named, not run: which repo a command works in is a guess from its text, and a clone
  # that is only read must not get its hooks switched on.
  if [[ "$FLOOR_REASON" == unset && -d "$MAIN_ROOT/.githooks" ]]; then
    arm_suffix+=" The git-hook floor is not armed in this checkout. Arm it, then run the command again: bash \"$SELF_DIR/arm-git-hooks.sh\" --repo \"$MAIN_ROOT\"."
    return 0
  fi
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
# The text of an issue or a pull request sets these off too: say what to change.
QUOTED_TEXT_HINT="Text that only quotes this command, such as an issue, pull request or commit message body, trips this refusal too: put such a body in a file and pass it with the body-file flag (for example --body-file), so the command line does not carry it."

# git never shows a hook an alias as text, and a `-c core.hooksPath=` in one runs before
# git reaches a ref. So the body behind each verb that is not git's own is read with the
# scans a clause gets, one level deep.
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
# pre-push runs for `git push` and nothing else.
send_pack_deny() {
  deny "Refusing 'git send-pack': git runs no hook for it (pre-push runs only for git push), so the git-hook floor, armed or not, cannot see the refs it moves (house.json at $toplevel). Use git push and name the branch."
}
worktree_create_deny() {
  deny "Refusing '$CREATES': the main checkout is the one every peer session and the user hold. Branch in a worktree: enter one through the harness's worktree tool (inside the Bash sandbox a manual \`git worktree add\` fails read-only), or run: git worktree add -b <branch> <path> origin/<default>. ${QUOTED_TEXT_HINT} (house rule: treat git state as shared across sessions)"
}

# ── The strict reader, only where the floor is not armed ─────────────────
# It refuses what it cannot read, and every branch-moving command counts for every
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
  local exempt=''
  if staged_only_carve_outs; then return 0; fi
  if [[ -n "$carve_outs" ]]; then
    exempt="${carve_outs%$'\n'}"
    exempt=" (paths matching a house.json carveOuts glob are exempt: ${exempt//$'\n'/ })"
  fi
  deny "Refusing to commit on '$on'$where: this branch needs a PR. house.json at $toplevel requires a feature branch and a PR for this repo. Work in a worktree: enter one through the harness's worktree tool (inside the Bash sandbox a manual \`git worktree add\` fails read-only), or run: git worktree add -b kind/short-name ../${toplevel##*/}-kind-short-name, in a separate call, then commit there and open a PR. ${QUOTED_TEXT_HINT}${exempt}${arm_suffix}"
}
# A push must name a remote and at least one refspec, in plain characters, with flags
# that take no value. What the config would decide is refused.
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
        # A revision suffix still names the commit, and `head` is HEAD where case folds.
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
  # git sends a refspec with no `:` where remote.<name>.push maps it, whichever remote is
  # named, or where the branch's upstream says.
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
# Refused whatever branchPolicy says: a repo on `direct` today is one merged PR away from
# `pr`. A heredoc is hundreds of clauses that name no git, so the loop passes over one
# that lacks every text its scans act on: that test must stay wider than the scans.
worth_scanning() {
  local LC_ALL=C
  case "$1" in
    *git*|*--no-veri*|*--config-env*|*--exec-path*|*GIT_*|*HUSKY=0*|*LEFTHOOK=0*|*commit*|\
    *[hH][oO][oO][kK]*|*[iI][nN][cC][lL][uU][dD][eE]*|*.[gG][iI][tT]*) return 0 ;;
  esac
  return 1
}
run_early_scans() {
  local clause
  while IFS= read -r clause; do
    worth_scanning "$clause" || continue
    audit_read "$clause" || disable_scan "$clause"
    git_scan "$clause"
  done <<<"$CLAUSES"
  alias_scans
}
# In a payload cwd the command does not touch (`cwd`) only what is refused in every
# checkout counts.
run_branch_scans() {
  if [[ "$1" == set && -n "$CREATES" && "$MAIN_ROOT" == "$toplevel" ]]; then worktree_create_deny; fi
  # The github module off does not stand down the rule above (ADR 0017).
  [[ "$github_module" != off ]] || return 0
  [[ "$SEND_PACK" -eq 0 ]] || send_pack_deny
  [[ "$1" == set ]] || return 0
  [[ "$MOVES" -eq 1 || "$VERB_UNREAD" -eq 1 || -n "$VERBS_UNKNOWN" ]] || return 0
  if floor_is_armed; then return 0; fi
  set_arm_suffix
  unarmed_scan
}

# ── A target of a file or MCP tool ───────────────────────────────────────
# Every path under .githooks/ is refused, not only the vendored ones: the repo's own
# files there run in the same dispatchers. $1 is the payload pass's letter, $2 the
# directory.
decide_target() {
  case "$1" in
    x) deny "Refusing this tool call: its payload could not be parsed as a tool call (empty or malformed JSON, or a Bash or Monitor command that is not a string), so this hook cannot tell which tool it is or whether it disables the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Retry the call; if it keeps failing, report the payload the harness sent." ;;
    n) deny "Refusing this $tool_name call: its payload names no path (file_path, or notebook_path for NotebookEdit, is missing, empty, or not a string), so this hook cannot tell whether it writes into the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Retry with the target given as a path string." ;;
    u) deny "Refusing this $tool_name call: it names git's per-user config, which can set core.hooksPath or define an alias for every repository on this machine, including this one (house.json at $toplevel). Nothing in the repo would show the change. Set what you need with an explicit git config command in the repo, or ask house doctor what the floor reads." ;;
    # A folder deeper in the repo, such as a test fixture, is no floor.
    p) [[ "$2" -ef "$toplevel" ]] || return 0 ;;
  esac
  deny "Refusing this $tool_name call: it names a path in .githooks or .git, the git-hook floor that enforces this repo's branch policy or the git directory it is wired in (house.json at $toplevel). Change a hook through a PR from a checkout you do not commit from; house render --apply restores the vendored ones only while the github module is on, and house doctor reports what is wrong. If an MCP call only carries text that mentions such a path, word it without the path."
}

# ── Deciding one checkout ────────────────────────────────────────────────
SEEN=$'\n'   # the checkouts a command has been decided for
# decide_for_target <dir> <why>: for a command, `set`, or `cwd` for a payload cwd it does
# not touch; for a target, its letter.
decide_for_target() {
  local probe rest common
  # No repo and no house.json fail open, so an earlier target's trap must not fire here.
  trap - ERR
  # Three lines in a checkout, two inside a git directory, none outside a repo.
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

  # A linked worktree shares its config with the checkout that made it. git reports an
  # absolute common dir exactly then.
  MAIN_ROOT="$toplevel"
  case "$common" in
    /*/.git) if [[ -d "${common%/.git}" ]]; then MAIN_ROOT="${common%/.git}"; fi ;;
  esac

  # From HEAD, so an edit counts once a PR has landed it; the working tree only in a repo
  # still adopting house. --no-replace-objects, because a replace ref rewrites what `git
  # show` returns without touching a branch.
  local house_json='' house_src="HEAD:house.json"
  house_json=$(trap - ERR; git --no-replace-objects "${git_dir_arg[@]}" show HEAD:house.json 2>/dev/null || true)
  if [[ -z "$house_json" ]]; then
    [[ -f "$toplevel/house.json" ]] || return 0
    house_src="$toplevel/house.json (HEAD carries none yet)"
    house_json=$(trap - ERR; cat "$toplevel/house.json" 2>/dev/null || true)
  fi
  [[ -n "$house_json" ]] || return 0

  # Each field behind a record-separator line. A string with a control character could move
  # a line into another field, so it is unreadable, and so is a file that is not exactly
  # one JSON document. The module is `off` only for the literal false (ADR 0017).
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

  # From here an unexpected failure denies.
  trap crashed ERR
  trap crashed_on_exit EXIT

  # TEST HOOK ONLY: a planted failure, for the ERR trap's refusal.
  if [[ "${HOUSE_TEST_CRASH:-}" == "1" ]]; then
    false
  fi

  if [[ "$MODE" != bash ]]; then decide_target "$2" "$1"; return 0; fi
  run_early_scans

  # A repo-local guard changes nothing here (ADR 0020).
  [[ "$branch_policy" != direct ]] || return 0
  run_branch_scans "$2"
  return 0
}

# ── Decide ───────────────────────────────────────────────────────────────
if [[ "$MODE" == targets ]]; then
  while IFS= read -r target; do decide_for_target "${target:1}" "${target:0:1}"; done <<<"$targets"
  exit 0
fi
# The payload cwd comes last where the command does not touch it, for what is refused in
# every checkout.
decide_command() {
  local i
  # Before any repo is known, so a reader that fails refuses everywhere.
  trap crashed ERR
  trap crashed_on_exit EXIT
  read_command
  for ((i = CWD_APART; i < ${#DIRS[@]}; i++)); do
    decide_for_target "${DIRS[$i]}" set
  done
  phys_of "$payload_cwd"
  decide_for_target "$PHYS" cwd
}
decide_command

exit 0
