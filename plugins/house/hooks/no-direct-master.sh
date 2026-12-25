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
#     HUSKY=0, LEFTHOOK=0, a change to .githooks or the git directory
#     (disable_scan, run_file_scan)
#   - plumbing that moves a protected branch or rewrites an object, and the same
#     in the body of a configured alias (plumbing_scan, alias_scans)
#   - a commit, push or history command aimed at a repository it names through a
#     computed, missing or bare -C, GIT_DIR or --git-dir (dir_target_scan)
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
# A checkout whose core.hooksPath is only unset or dead is armed on the spot.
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
# whose command is not a string; a path over PATH_MAX_BYTES; an MCP input past the
# scan's time budget; a house.json that cannot be read; and any internal failure
# once the policy is read (the ERR and EXIT traps). hooks.json's onFailure blocks
# what never got to decide (ADR 0018).
#
# Reads the PreToolUse JSON payload on stdin and prints a `permissionDecision:
# deny` object, or nothing, and exits 0. Bash 3.2 and BSD tools (macOS): no
# associative arrays, no `mapfile`.
#
# `-E` (errtrace) is required, not decorative: without it `trap ... ERR` does
# not propagate into shell functions, so a failure inside one would silently
# pass instead of tripping the crash-deny path. Deliberately no `-e`: the trap
# alone fires on an unguarded failing command, and skipping `-e` means a stray
# failure BEFORE the trap is armed falls through to the final `exit 0`, i.e.
# fails open, which is what the adoption gates want anyway (a fatal error
# there exits non-zero instead, which hooks.json's onFailure refuses in every
# repo on Claude Code 2.1.295 and later, ADR 0018). `-f`: nothing here
# needs pathname expansion (carve-out globs are matched by `case`, which -f
# does not touch), and an unquoted refspec token such as `m?ster` used to
# expand against the hook's own cwd, so the decision depended on which files
# happened to be there (#1, review round 3).
set -Euf -o pipefail

payload=$(cat)

# The file modes' scan runs against a time budget, since a hook that passes
# its `timeout` (5 s for this hook in hooks.json; a change there is a change
# here) makes no decision: hooks.json's `onFailure: "block"` turns that into
# a refusal with no reason on Claude Code 2.1.295 and later, and an older
# CLI lets the call through. The budget denies first, with a reason, and
# leaves margin for the jq passes, the deny, and a slow machine. Elapsed
# time is read with builtins: EPOCHREALTIME (bash 5, microseconds), or
# SECONDS (whole seconds, so the stop comes up to one second early) on the
# bash 3.2 macOS ships.
SCAN_BUDGET_MS=2000
# HOUSE_SCAN_BUDGET_MS, a positive integer, LOWERS the budget (the suite sets
# 1 so an overrun does not depend on machine speed). It is only ever taken
# when smaller, so no environment can make the guard scan longer or pass more.
case "${HOUSE_SCAN_BUDGET_MS:-}" in
  ''|*[!0-9]*) ;;
  *) if (( 10#$HOUSE_SCAN_BUDGET_MS > 0 && 10#$HOUSE_SCAN_BUDGET_MS < SCAN_BUDGET_MS )); then
       SCAN_BUDGET_MS=$((10#$HOUSE_SCAN_BUDGET_MS))
     fi ;;
esac
# A path longer than this many bytes names nothing: 4096 is the largest
# PATH_MAX among the platforms this hook runs on (Linux 4096, macOS 1024), so
# the OS cannot resolve it. It is also where checking stops being cheap: the
# path handling below costs time quadratic in a path's length, and a path of
# a few tens of KB used to outrun the timeout and pass the call. So a longer
# path is unreadable input, decided before any of that handling runs.
PATH_MAX_BYTES=4096
# Sets PATH_BYTES to the length of $1 in bytes (C locale), with a builtin.
path_bytes() { local LC_ALL=C; PATH_BYTES=${#1}; }
HOOK_T0_US="${EPOCHREALTIME:-}"; HOOK_T0_US="${HOOK_T0_US//[!0-9]/}"
HOOK_T0_S="$SECONDS"
# Returns 0 once the scan has spent its budget.
scan_over_budget() {
  local now
  if [[ -n "$HOOK_T0_US" ]]; then
    now="${EPOCHREALTIME:-}"; now="${now//[!0-9]/}"
    (( (now - HOOK_T0_US) / 1000 >= SCAN_BUDGET_MS ))
  else
    # Whole seconds only: count the current second as spent, which leaves
    # the 2000 ms default at two ticks and makes a sub-second budget trip at
    # once rather than at the next tick.
    (( (SECONDS - HOOK_T0_S) * 1000 + 999 >= SCAN_BUDGET_MS ))
  fi
}

# No early exit on the raw text. There used to be one for a payload naming
# no git, hook, HUSKY or LEFTHOOK text, but every real payload carries
# hook_event_name, so it only ever ended payloads that were not the harness's,
# a malformed one included, which the house hook rule says must deny. Every
# payload goes to the jq pass; the cheap exits are the per-mode ones below.
payload_unreadable=0

# jq is a hard dependency for parsing the payload and house.json. Missing, we
# cannot read tool_input at all, so we cannot tell a safe command from a
# dangerous one. Fail CLOSED rather than let the harness treat a crash as
# "hook produced no decision" (non-blocking, i.e. the guard silently
# vanishes). Hand-written JSON, since jq is exactly what is missing.
# Every payload, a malformed one included, and in any repo: without jq not
# even adoption can be tested.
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

# The plugin's own copy of the floor: what an armed checkout's .githooks must
# be byte-identical to, unless a merge vouches for it (floor_is_armed). Sits
# beside this hook inside the plugin.
# dirname with builtins: every process this hook starts is latency, and under
# an exec-scanning endpoint agent a lot of it (#460).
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

# git's own command names, from `git --list-cmds=builtins,main,others` on git
# 2.23 and 2.54 unioned. While the floor is not armed, a verb that is not on
# this list is not readable (an alias, a typo, a computed word) and is refused
# rather than guessed at. Aliases are never resolved: that was a seam.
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

# One jq pass for the payload: this hook runs on every Bash call, so each
# process it spawns is latency the session pays. Every field is emitted with a
# one-character prefix so an empty value still occupies a line, and the
# command goes LAST because it is the only field that can hold newlines.
# NotebookEdit names its target in notebook_path; it is read into file_path
# so the file rules below apply to it unchanged. For the file tools a path
# that is missing or not a string reads as empty, which file mode refuses.
# Every field is read type-safely: a number, an array or an object where a
# string belongs reads as empty rather than throwing, since a throw here used
# to end in the valid-JSON allow below with the whole call unread. A Bash
# command that is not a string is flagged (`k1`): what would run cannot be
# read, so it is an unreadable payload, not an empty command.
# The Monitor tool runs a shell command in the background under Bash's
# permission rules, so its `command` is read exactly as Bash's is. Claude
# Code 2.1.314 began sending a Monitor command to hooks matched on Bash as a
# Bash payload (observed); before it, a hook matched on Bash alone never ran
# for one, and this hook let a call named `Monitor` through unread. A Monitor
# call with no `command` key is a WebSocket watch (a `ws` input), which runs
# nothing in a shell; one whose `command` is present but not a string, or
# whose tool_input is not an object, is flagged like Bash's.
# hook_event_name is read only to name the event a deny answers: a skill's
# inline `!` command arrives as
# PreSkillShellCommand (Claude Code 2.1.332, #572) with the Bash payload
# fields, and is decided as a Bash call. jq reduces it to one of two words, so
# no value of it can hold a newline that would shift the command's line.
payload_fields=$(jq -r '((.tool_name | strings) // "") as $t
  | ((.tool_input | objects) // {}) as $in
  | "t" + $t, "w" + ((.cwd | strings) // ""),
  "f" + ((if $t == "NotebookEdit" then $in.notebook_path else $in.file_path end
          | strings) // ""),
  "k" + (if ($t == "Bash" or ($t == "Monitor"
              and (((.tool_input | type) != "object") or ($in | has("command")))))
            and ($in.command | type) != "string" then "1" else "" end),
  "e" + (if .hook_event_name == "PreSkillShellCommand" then "PreSkillShellCommand"
         else "PreToolUse" end),
  "c" + (($in.command | strings) // "")' \
  <<<"$payload" 2>/dev/null) || payload_fields=''
# A payload that does not parse names neither the tool nor its cwd. Valid JSON
# whose top level is not an object is not a payload and is allowed as before;
# empty or garbage stdin is unreadable, and is refused below in an adopted
# repo, found from the hook's own working directory (the project the harness
# runs it in). This costs a process only on the failure path.
if [[ -z "$payload_fields" ]]; then
  _trim="${payload//[[:space:]]/}"
  if [[ -n "$_trim" ]] && jq empty <<<"$payload" >/dev/null 2>&1; then
    exit 0
  fi
  payload_unreadable=1
fi
tool_name="${payload_fields%%$'\n'*}"; _rest="${payload_fields#*$'\n'}"
payload_cwd="${_rest%%$'\n'*}"; _rest="${_rest#*$'\n'}"
file_path="${_rest%%$'\n'*}"; _rest="${_rest#*$'\n'}"
cmd_unreadable="${_rest%%$'\n'*}"; _rest="${_rest#*$'\n'}"
hook_event="${_rest%%$'\n'*}"; cmd="${_rest#*$'\n'}"
tool_name="${tool_name#t}"; payload_cwd="${payload_cwd#w}"
file_path="${file_path#f}"; cmd_unreadable="${cmd_unreadable#k}"
hook_event="${hook_event#e}"; cmd="${cmd#c}"
# Unreadable payloads carry no fields at all.
[[ -n "$hook_event" ]] || hook_event='PreToolUse'
if [[ "$payload_unreadable" -eq 1 ]]; then
  MODE='unreadable'; payload_cwd="$PWD"; file_path=''; cmd=''
elif [[ "$cmd_unreadable" == 1 ]]; then
  # The payload parsed, so its cwd is readable and names the repo.
  MODE='unreadable'; payload_cwd="${payload_cwd:-$PWD}"; file_path=''; cmd=''
else
  case "$tool_name" in
    Bash|Monitor) MODE='bash'; file_path='' ;;
    Edit|Write|MultiEdit|NotebookEdit) MODE='file'; cmd='' ;;
    # The matcher sends every MCP tool (the harness tests it unanchored, so a
    # narrower regex there is not a boundary); a write is decided here, from a
    # verb anywhere in the name, in any case, with builtins only.
    mcp__*)
      case "$tool_name" in
        *[Ww][Rr][Ii][Tt][Ee]*|*[Ee][Dd][Ii][Tt]*|*[Cc][Rr][Ee][Aa][Tt][Ee]*|\
        *[Mm][Oo][Vv][Ee]*|*[Rr][Ee][Nn][Aa][Mm][Ee]*|\
        *[Dd][Ee][Ll][Ee][Tt][Ee]*|*[Rr][Ee][Mm][Oo][Vv][Ee]*|\
        *[Aa][Pp][Pp][Ee][Nn][Dd]*|*[Pp][Aa][Tt][Cc][Hh]*|*[Ss][Aa][Vv][Ee]*|\
        *[Pp][Uu][Tt]*|*[Uu][Pp][Ll][Oo][Aa][Dd]*|*[Uu][Pp][Dd][Aa][Tt][Ee]*|\
        *[Cc][Oo][Pp][Yy]*|*[Rr][Ee][Pp][Ll][Aa][Cc][Ee]*|\
        *[Ii][Nn][Ss][Ee][Rr][Tt]*) MODE='mcp'; cmd=''; file_path='' ;;
        *) exit 0 ;;
      esac ;;
    *) exit 0 ;;
  esac
fi

# The reason goes to jq on stdin, never as an argument: it can quote a
# payload-derived path, and Linux refuses to exec a program with any one
# argument over 128 KB (MAX_ARG_STRLEN), which would turn a refusal into a
# crash. The event it names is the payload's when that is PreSkillShellCommand,
# else PreToolUse; the hand-written denies say PreToolUse, which blocks a
# skill's command too (probed on 2.1.332, #572).
deny() {
  printf '%s' "$1" | jq -Rs --arg ev "$hook_event" '{hookSpecificOutput: {hookEventName: $ev,
    permissionDecision: "deny", permissionDecisionReason: .}}'
  exit 0
}

# Fires on any unexpected internal failure once armed (the `trap` call in
# decide_for_target, deliberately deferred until after the policy read).
# Hand-written JSON, and it disables its own trap first: if something inside
# THIS handler failed, jq is the likely culprit, and retriggering the trap
# from inside its own handler would recurse.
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

# A fatal shell error (an unset variable under `set -u`, a bad substitution)
# exits non-zero without firing ERR, and the harness reads any non-zero exit
# here as no objection unless hooks.json's onFailure blocks it, which a CLI
# older than 2.1.295 ignores, so the call went through (#147). Armed beside
# the ERR trap: every deliberate exit in this hook is 0, so a non-zero one is
# a crash, and this turns it into a deny with a reason.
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
  f="(^|[[:space:]$nl])(-m|--message|-F|--file)=?$b*"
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

# Sets file_abs, file_norm and file_symlinked for file_path. Returns 1 for a
# path that needs nothing further, which is every ordinary Edit and Write.
prep_file_target() {
  # The path as a lexical resolver lands it: `.` and empty segments go and a
  # `..` drops the segment before it, whether or not that segment exists. The
  # raw `<repo>/nosuch/../.githooks/pre-push` puts `nosuch/..` in front of the
  # hooks directory, and `cd -P` of a parent that does not exist fails. Pure
  # bash, because every Edit and Write pays for it.
  file_abs="$file_path"
  case "$file_abs" in /*) ;; *) file_abs="${payload_cwd:-.}/$file_abs" ;; esac
  file_norm="$file_abs"
  case "$file_norm" in
    /*)
      _rest="${file_norm#/}/"; file_norm=''
      while [[ -n "$_rest" ]]; do
        _seg="${_rest%%/*}"; _rest="${_rest#*/}"
        case "$_seg" in
          ''|.) ;;
          ..) file_norm="${file_norm%/*}" ;;
          *) file_norm+="/$_seg" ;;
        esac
      done
      file_norm="${file_norm:-/}" ;;
  esac
  # A relative path is read without the cwd in front of it, as it always was,
  # so a checkout under a directory named for hooks costs nothing extra.
  _norm_text="$file_norm"
  case "$file_path" in /*) ;; *) _norm_text="${file_norm#"${payload_cwd%/}"/}" ;; esac
  # .githooks, .GITHOOKS, .git/config, .git/hooks, ~/.gitconfig, the XDG
  # spelling of the per-user config (no dot at all), and any path whose name
  # says "hook", in the path as given or as normalized. Anything else goes to
  # the full scan only when a component of it is a symlink, tested from the
  # file up to the nearest directory holding .git (the repo root) with
  # builtins alone: a plainly named link into .githooks or the git directory
  # spells none of these words. A symlink above that root cannot move the
  # path out of the repo it resolves in, and on macOS /var and /tmp are
  # symlinks that every path would otherwise trip.
  file_symlinked=0
  case "$file_path"$'\n'"$_norm_text" in
    *.[gG][iI][tT]*|*[gG][iI][tT]/[cC][oO][nN][fF][iI][gG]*|*[hH][oO][oO][kK]*) ;;
    *)
      _p="$file_abs"
      while [[ "$_p" == */* ]]; do
        if [[ -L "$_p" ]]; then file_symlinked=1; break; fi
        [[ -e "$_p/.git" ]] && break
        _p="${_p%/*}"
      done
      [[ "$file_symlinked" -eq 1 ]] || return 1 ;;
  esac
  return 0
}
# A file tool with no readable path goes on to the decision, which refuses
# it in an adopted repo: the payload is unreadable, not harmless.
path_too_long=0
if [[ "$MODE" == file && -n "$file_path" ]]; then
  path_bytes "$file_path"
  if (( PATH_BYTES > PATH_MAX_BYTES )); then path_too_long=1; else prep_file_target || exit 0; fi
fi

# One clause per line: the text split on every shell separator, so a scan that
# walks clauses reads ALL of them and a command chained behind an innocent one
# is not missed (#1). Parentheses and backticks become SPACES, not clause
# breaks: a substitution closes with `)` glued to the last token and a space
# frees it, while a break there would move the rest of the command out of the
# clause. The substitution clears the ERR trap first, so a failing sed
# makes the assignment fail in this shell, where the trap denies; inherited
# under errtrace, the trap would print its deny into CLAUSES and the parent
# would carry on with no decision.
# One sed pass, linear in the text (#290), under LC_ALL=C: a byte that is not
# UTF-8 would stop it in a UTF-8 locale, and the clauses after it were lost.
CLAUSES=''
split_clauses() {
  local nl=$'\\\n' soh=$'\x01'
  # A bare `&` is the backgrounding operator and is a clause break; `>&`, a
  # stream-duplicating redirection (2>&1, 1>&2, >&1, >&2), is not one, and the
  # `&` split must not cut it in half. Protected first with a control
  # character, and restored by the last command, as `\&`: in a replacement a
  # bare `&` means "the matched text". `|&` is a pipe that carries stderr too:
  # one break (#147).
  CLAUSES=$(trap - ERR; printf '%s' "$1" | LC_ALL=C sed \
      -e "s/>&/>$soh/g; s/||/$nl/g; s/|&/$nl/g; s/&&/$nl/g; s/;/$nl/g; s/&/$nl/g; s/|/$nl/g" \
      -e "s/[()\`]/ /g" -e "s/$soh/\\&/g")
}

# ── Shared predicates (the checker mirrors these definitions) ────────────
# True if branch $1 is in $protected_list (set once house.json has been read),
# one name a line. A push asks this for each part of each word, so it is one
# match and no here-string, which costs about 0.2 ms on bash 3.2: 3,000
# redirected words took the guard 2.8 s (#945).
# A name that differs from a listed one only in case is protected too where the
# target repo's core.ignorecase is true: there both are one ref (#982). Git is
# asked for that only on such a name, and once per target.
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

# True (0) only if carve_outs is non-empty AND every newline-delimited path in
# $1 matches at least one carve-out glob, under shell `case` semantics (`*`
# crosses `/`). An empty diff never satisfies a carve-out, so "nothing staged"
# cannot be mistaken for "carve-out-only".
carve_out_satisfied() {
  local diff_paths="$1"
  [[ -z "$carve_outs" ]] && return 1
  [[ -z "$diff_paths" ]] && return 1
  local path glob ok
  while IFS= read -r path; do
    [[ -z "$path" ]] && continue
    ok=1
    while IFS= read -r glob; do
      [[ -z "$glob" ]] && continue
      # Intentional unquoted glob expansion: $glob is a house.json pattern,
      # matched as a shell glob (so `*` crosses `/`), not a literal string.
      # shellcheck disable=SC2254
      case "$path" in
        $glob) ok=0; break ;;
      esac
    done <<<"$carve_outs"
    [[ "$ok" -ne 0 ]] && return 1
  done <<<"$diff_paths"
  return 0
}

# ── Reading one clause ───────────────────────────────────────────────────
# clause_tokens TEXT sets the caller's `toks` to TEXT's words, exactly what
# `IFS=$' \t\n' read -r -a toks <<<"$TEXT"` gave: the first line only, split
# on blanks, nothing expanded. That here-string cost about a millisecond a
# clause on macOS's bash 3.2, and a long heredoc is thousands of clauses
# (#314). Word splitting does the same split without one, provided pathname
# expansion is off, which hooks_dir_files briefly undoes; it is forced off
# here and left as the caller had it. A clause with a newline (an alias body)
# goes back to read itself: in a UTF-8 locale `${1%%$'\n'*}` is quadratic in
# the clause's length on bash 3.2, and a 66 KB one-line command took 5 s.
# A clause of more than 4096 characters is split in the C locale: the split
# breaks only on ASCII blanks, which no UTF-8 character contains, so the words
# are the same bytes, and on a long clause each step costs about a fifth of
# what it does in a UTF-8 locale (#467). Switching costs about 30 microseconds
# a call, which a short clause, of which a command can hold thousands, does not
# earn back; `${s:4096:1}` finds a long one without measuring all of it.
# tests/hooks/run.sh pins the equivalence.
clause_tokens() {
  local s="$1" IFS=$' \t\n' glob=0
  if [[ -n "${s:4096:1}" ]]; then local LC_ALL=C; fi
  case "$s" in *$'\n'*) read -r -a toks <<<"$s"; return 0 ;; esac
  case "$-" in *f*) ;; *) glob=1; set -f ;; esac
  # shellcheck disable=SC2206 # the split is the point; -f is on
  toks=($s)
  if [[ "$glob" -eq 1 ]]; then set +f; fi
  return 0
}
# git_split CLAUSE sets GV_VERB (the first token after `git` that is not a
# global option, the value-taking ones skipped) and GV_ARGS (the tokens after
# it, one per line), GV_DIRS (its -C values, one per line) and GV_CONF (1 when it
# carries a `-c`). Returns 1 when the clause runs no git command (GV_BAD=0) or
# when it runs one whose verb is not a literal word (GV_BAD=1).
GV_VERB=''; GV_ARGS=''; GV_BAD=0; GV_DIRS=''; GV_CONF=0
# args_tokens TEXT sets the caller's `toks` to every blank-separated word of
# TEXT, newlines included. git_next hands it GV_ARGS (one word per line, no
# word holding a blank) as it is, where it used to turn the newlines into
# spaces first: that `${GV_ARGS//$'\n'/ }` is quadratic in the text's length
# on macOS's bash 3.2, four scans ran it, and one 20 KB clause took 8 s a
# scan (#467). Pathname expansion is forced off, as in clause_tokens.
args_tokens() {
  local s="$1" IFS=$' \t\n' glob=0
  if [[ -n "${s:4096:1}" ]]; then local LC_ALL=C; fi
  case "$-" in *f*) ;; *) glob=1; set -f ;; esac
  # shellcheck disable=SC2206 # the split is the point; -f is on
  toks=($s)
  if [[ "$glob" -eq 1 ]]; then set +f; fi
  return 0
}
git_split() {
  local toks=() i=0 n tok
  GV_VERB=''; GV_ARGS=''; GV_BAD=0; GV_DIRS=''; GV_CONF=0
  if [[ "${2:-}" == args ]]; then args_tokens "$1"; else clause_tokens "$1"; fi
  n="${#toks[@]}"
  while [[ "$i" -lt "$n" ]]; do
    tok="${toks[$i]}"; i=$((i + 1))
    [[ "$tok" == git || "$tok" == */git ]] || continue
    while [[ "$i" -lt "$n" ]]; do
      tok="${toks[$i]}"; i=$((i + 1))
      case "$tok" in
        -C) GV_DIRS+="${toks[$i]:-}"$'\n'; i=$((i + 1)) ;;
        -c) GV_CONF=1; i=$((i + 1)) ;;
        --git-dir|--work-tree|--namespace|--super-prefix|--config-env|--attr-source) i=$((i + 1)) ;;
        -*) ;;
        git|*/git) ;;   # a git where the verb should be starts a new command
        *'$'*|*'{'*) GV_BAD=1; return 1 ;;
        *)
          GV_VERB="$tok"
          # The rest, one word per line, in one expansion: a loop that
          # appended each word cost thousands of steps a call on a 200 KB
          # clause, and the scans make dozens of calls (#467).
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
# A clause can hold more than one git command (one inside a substitution is a
# second). git_next reloads GV_* from what follows the verb just read.
git_next() { git_split "$GV_ARGS" args; }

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
# the set. The payload cwd leaves it in two cases only: the command starts with a
# `cd` to a literal directory and holds no lone `&`, or every git command in it
# carries a literal `-C`; and never beside a path this cannot read. One pass over the clauses finds the set and what else
# does not depend on the checkout.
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
  args_tokens "$GV_ARGS"; n="${#toks[@]}"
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
    clause_tokens "$clause"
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
# Read clause by clause over the WHOLE command. Every entry is a literal: no
# shape-guessing, nothing an abbreviation or a rename quietly widens. This list
# is fast feedback, not the guard: floor_is_armed re-reads the floor's own
# bytes on every call, so a disable this list misses shows up there.
disable_scan() {
  local clause="$1" toks=() i n tok next_tok='' commit_seen=0 sed_seen=0 floorish=0
  local has_git_tok=0 t2 t2s
  local config_read_ok=0 t3 config_bad=0 config_eq=0
  # Any case: the default macOS volume is case-insensitive, so `rm
  # .GITHOOKS/pre-push` removes the floor just as well.
  case "$clause" in
    *.[gG][iI][tT][hH][oO][oO][kK][sS]*|*.[gG][iI][tT]/[cC][oO][nN][fF][iI][gG]*|*.[gG][iI][tT]/[hH][oO][oO][kK][sS]*) floorish=1 ;;
  esac
  clause_tokens "$clause"
  n="${#toks[@]}"
  # The three key patterns below fire only in a clause that could actually
  # RUN git, or that assigns the key with `=`: prose naming the key (a `gh
  # issue create --title`, an `echo`) is not a way to read or write it.
  # An empty clause (`;;`, a separator before a space) leaves toks empty, and
  # bash before 4.4 calls a bare "${toks[@]}" of an empty array unbound (#147).
  for t2 in ${toks[@]+"${toks[@]}"}; do
    t2s="$t2"
    case "$t2s" in "'"*|'"'*) t2s="${t2s:1}" ;; esac
    case "$t2s" in git|*/git) has_git_tok=1; break ;; esac
  done
  # `git config --get`/`--get-all`/`--get-regexp core.hooksPath`, and nothing
  # else the clause does at the same time, only READS the key: house doctor
  # is still the way to ask, but this one spelling is not a way to change it.
  # Read over the WHOLE clause, not just the args git_split hands back after
  # the verb: git's own `-c key=value` sits BEFORE the verb and never reaches
  # GV_ARGS, and `-c core.hooksPath=/dev/null config --get core.hooksPath` is
  # a write riding along with a read, not a read.
  if [[ "$has_git_tok" -eq 1 ]] && git_split "$clause" && [[ "$GV_VERB" == config ]]; then
    for t3 in "${toks[@]}"; do
      case "$t3" in
        --get|--get-all|--get-regexp) config_read_ok=1 ;;
        --add|--replace-all|--unset|--unset-all|--rename-section|--remove-section|--edit|-e|-c|--file|-f|--blob)
          config_bad=1 ;;
        *=*) config_eq=1 ;;
      esac
    done
    [[ "$config_bad" -eq 0 && "$config_eq" -eq 0 ]] || config_read_ok=0
  fi
  for ((i = 0; i < n; i++)); do
    tok="${toks[$i]}"
    next_tok=''
    [[ $((i + 1)) -lt "$n" ]] && next_tok="${toks[$((i + 1))]}"
    case "$tok" in
      # git takes unambiguous abbreviations; --no-ver is ambiguous with
      # --no-verbose, so the list starts a letter later.
      --no-veri|--no-verif|--no-verify) floor_deny "$tok" ;;
      --config-env|--config-env=*|--exec-path|--exec-path=*) floor_deny "$tok" ;;
      GIT_CONFIG_*|GIT_EXEC_PATH|GIT_EXEC_PATH=*) floor_deny "$tok" ;;
      HUSKY=0|LEFTHOOK=0) floor_deny "$tok" ;;
      # Any spelling of core.hooksPath, case-insensitively, wherever it sits:
      # `-c core.hooksPath=`, `git config core.hooksPath`, `--unset`, or the
      # space-separated INI form (`hooksPath = /x`, next token starts `=`). A
      # bare read (`git config --get core.hooksPath`, see config_read_ok
      # above) is readable; every other git-clause spelling, and any
      # assignment, is not.
      *[hH][oO][oO][kK][sS][pP][aA][tT][hH]*)
        if [[ "$config_read_ok" -eq 0 ]] && { [[ "$has_git_tok" -eq 1 ]] || [[ "$tok" == *=* ]] || [[ "$next_tok" == =* ]]; }; then
          floor_deny "$tok"
        fi ;;
      # A config include can set core.hooksPath from a file outside the repo,
      # and `git config --get core.hooksPath` resolves it, so the floor reads
      # as disarmed while nothing in .git/config says so.
      *[iI][nN][cC][lL][uU][dD][eE].[pP][aA][tT][hH]*)
        if [[ "$has_git_tok" -eq 1 ]] || [[ "$tok" == *=* ]] || [[ "$next_tok" == =* ]]; then floor_deny "$tok"; fi ;;
      *[iI][nN][cC][lL][uU][dD][eE][iI][fF]*)
        if [[ "$has_git_tok" -eq 1 ]] || [[ "$tok" == *=* ]] || [[ "$next_tok" == =* ]]; then floor_deny "$tok"; fi ;;
    esac
    if [[ "$tok" == commit ]]; then commit_seen=1; fi
    # `-n` is --no-verify's short form on a commit. Any short-flag cluster
    # holding an n, after the word commit in this clause, is refused; the
    # false denies push the author to --message, which is fine.
    if [[ "$commit_seen" -eq 1 && "$tok" =~ ^-[A-Za-z]*n[A-Za-z]*$ ]]; then floor_deny "$tok"; fi
    # A mutation of the floor's own files. Reading them (cat, ls, bash
    # tests/...) passes; a mutator in the same clause does not.
    if [[ "$floorish" -eq 1 ]]; then
      case "$tok" in
        rm|mv|cp|chmod|chflags|truncate|tee|install|ln) floor_deny "$tok" ;;
        sed) sed_seen=1 ;;
        -i|-i*) if [[ "$sed_seen" -eq 1 ]]; then floor_deny "sed -i"; fi ;;
        # A stream redirected onto another stream (2>&1, 1>&2, >&1, >&2) goes
        # nowhere near the floor's files; every other `>` does.
        '2>&1'|'1>&2'|'>&2'|'>&1') : ;;
        *'>'*) floor_deny "$tok" ;;
      esac
    fi
  done
  return 0
}
# The ref-writing plumbing that moves a protected branch with no commit and no
# push. reference-transaction catches these on git 2.28+; nothing does below
# that, so they are refused here on every git.
# A delete is deliberately NOT here: `git branch -D master` throws away a local
# ref the remote still has, and the floor allows it.
plumbing_scan() {
  local clause="$1" tok t need_flag flagged
  git_split "$clause" || return 0
  while :; do
    need_flag=-1
    case "$GV_VERB" in
      update-ref|symbolic-ref) need_flag=0 ;;
      push|branch) need_flag=1 ;;
      # A replace ref rewrites what every reader of an object sees, house.json
      # on HEAD included, with no commit and no ref move. The policy read above
      # passes --no-replace-objects; the verb itself is refused here, listing
      # included (accepted false deny: ask `git cat-file` instead).
      replace) floor_deny "git replace" ;;
    esac
    if [[ "$need_flag" -ge 0 ]]; then
      flagged=0
      while IFS= read -r tok; do
        case "$tok" in
          # A force-push is the floor's to refuse, and pre-push does; only the
          # delete is read here, because a deleted branch never reaches its
          # diff. On `git branch`, the movers (-f, -M, -m) count.
          -d|--delete) if [[ "$GV_VERB" == push ]]; then flagged=1; fi; continue ;;
          -f|-M|-m|--force|--move)
            if [[ "$GV_VERB" == branch ]]; then flagged=1; fi
            continue ;;
          -*) continue ;;
        esac
        # A remote-tracking ref is a target too: writing refs/remotes/<r>/main
        # is how the reference-transaction guard's "the remote already has
        # this commit" test was fooled.
        t="$tok"
        case "$t" in
          # Writing refs/replace/<sha> by hand is `git replace` spelled as
          # plumbing, and it changes what the policy read sees.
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

# A branch-moving command whose target repository is named rather than entered
# is refused in BOTH modes. Two shapes:
#   - `-C <dir>`: the directory is checked. Computed, missing, or bare is a
#     refusal (a bare mirror has no working tree, no house.json and no floor).
#   - `GIT_DIR=`, `GIT_WORK_TREE=`, `GIT_COMMON_DIR=`, `--git-dir=`,
#     `--work-tree=`: refused outright. These name a git directory and a work
#     tree separately, so "the checkout" this hook would check does not exist
#     as one thing, and core.hooksPath, house.json and the branch can each come
#     from a different place.
US=$'\x1f'   # parts a kind from its value; no path holds one
dir_is_bare() {
  local out
  out=$(trap - ERR; git -C "$1" rev-parse --is-bare-repository 2>/dev/null || true)
  [[ "$out" == true ]]
}
dir_target_scan() {
  local clause="$1" toks=() i n tok verb ent k d targets=''
  clause_tokens "$clause"
  n="${#toks[@]}"; i=0
  while [[ "$i" -lt "$n" ]]; do
    tok="${toks[$i]}"; i=$((i + 1))
    case "$tok" in
      GIT_DIR=*|GIT_WORK_TREE=*|GIT_COMMON_DIR=*) targets+="env${US}${tok%%=*}"$'\n'; continue ;;
      git|*/git) ;;
      *) continue ;;
    esac
    verb=''
    while [[ "$i" -lt "$n" ]]; do
      tok="${toks[$i]}"; i=$((i + 1))
      case "$tok" in
        -C) if [[ "$i" -lt "$n" ]]; then targets+="C${US}${toks[$i]}"$'\n'; i=$((i + 1)); fi ;;
        --git-dir|--work-tree) targets+="env${US}${tok}"$'\n'; i=$((i + 1)) ;;
        --git-dir=*|--work-tree=*) targets+="env${US}${tok%%=*}"$'\n' ;;
        -c|--namespace|--super-prefix|--config-env|--attr-source) i=$((i + 1)) ;;
        -*) ;;
        *) verb="$tok"; break ;;
      esac
    done
    case "$verb" in
      commit|push|send-pack|merge|rebase|cherry-pick|revert|am|commit-tree) ;;
      *) targets=''; continue ;;
    esac
    while IFS= read -r ent; do
      [[ -n "$ent" ]] || continue
      k="${ent%%"$US"*}"; d="${ent#*"$US"}"; d="${d//$SPACE/ }"
      if [[ "$k" == env ]]; then
        deny "Refusing 'git $verb' with '$d': the target of an environment-named repository is not checked (its git directory, work tree, house.json and core.hooksPath can each point somewhere else). Run the command from inside that checkout."
      fi
      case "$verb" in commit|push|send-pack) ;; *) continue ;; esac
      if ! path_is_literal "$d"; then
        deny "Refusing 'git $verb' with a computed git target ('$d'): this hook cannot tell which checkout it lands in, and a directory the shell builds has no floor it can verify. Use a literal path, or run the command from that checkout."
      fi
      case "$d" in '~'*) d="$HOME${d#\~}" ;; esac
      case "$d" in /*) ;; *) d="${payload_cwd:-.}/$d" ;; esac
      if [[ ! -d "$d" ]]; then
        deny "Refusing 'git $verb' at '$d': that directory does not exist, so this hook cannot check the branch policy or the git-hook floor there."
      fi
      if dir_is_bare "$d"; then
        deny "Refusing 'git $verb' at '$d': it is a bare repository, which has no working tree, no house.json and no git-hook floor, so nothing there enforces the branch policy. Push from a checkout, or fix it on the remote with a ruleset."
      fi
    done <<<"$targets"
    targets=''
  done
  return 0
}

# ── Is the floor intact and armed in this checkout? ──────────────────────
# Not "does the command mention hooksPath" but "is the floor there": the seven
# vendored files, executable, clean in git's eyes, vouched for by the plugin's own
# copy or by a merge, under a core.hooksPath this repo (or its main checkout) owns.
# core.hooksPath is read with `git config --get`, which resolves include.path
# and includeIf, so an include that points it at /dev/null reads as unarmed.
# Sets FLOOR_REASON to the first thing that failed, which picks the remedy.
FLOOR_REASON=''
# The reference-transaction hook, the only one of the three that sees a merge,
# rebase, cherry-pick, amend, reset or update-ref, arrived in git 2.28. On an
# older git the floor still refuses commits and pushes, but every history
# rewrite moves the branch with nothing watching, so a repo on such a git reads
# as NOT armed here and the unarmed scans stay on. Measured once per call.
GIT_VER=''; GIT_VER_OK=''
git_version_ok() {
  if [[ -z "$GIT_VER_OK" ]]; then
    local v maj min
    v=$(trap - ERR; git --version 2>/dev/null || true)
    v="${v#*version }"; v="${v%% *}"
    maj="${v%%.*}"; min="${v#*.}"; min="${min%%.*}"
    case "$maj" in ''|*[!0-9]*) maj=0 ;; esac
    case "$min" in ''|*[!0-9]*) min=0 ;; esac
    GIT_VER="$maj.$min"
    if [[ "$maj" -gt 2 ]] || { [[ "$maj" -eq 2 ]] && [[ "$min" -ge 28 ]]; }; then
      GIT_VER_OK=yes
    else
      GIT_VER_OK=no
    fi
  fi
  [[ "$GIT_VER_OK" == yes ]]
}
# The regular files under a hooks directory, relative to it, newline
# separated, in HD_LIST (HD_N counts them). Done with bash's own globbing
# rather than `find`, because this runs on the armed path of every call and a
# process costs about 8 ms here. Three levels is the whole shape a dispatcher
# can reach (<hook>.d/<file>); a symlink is deliberately NOT a regular file,
# the way `find -type f` reads it.
HD_LIST=''; HD_N=0
hooks_dir_files() {
  local base="$1" p q r
  HD_LIST=''; HD_N=0
  set +f
  shopt -s nullglob dotglob
  for p in "$base"/*; do
    if [[ -f "$p" && ! -L "$p" ]]; then HD_LIST+="${p#"$base"/}"$'\n'; HD_N=$((HD_N + 1))
    elif [[ -d "$p" && ! -L "$p" ]]; then
      for q in "$p"/*; do
        if [[ -f "$q" && ! -L "$q" ]]; then HD_LIST+="${q#"$base"/}"$'\n'; HD_N=$((HD_N + 1))
        elif [[ -d "$q" && ! -L "$q" ]]; then
          for r in "$q"/*; do
            if [[ -f "$r" && ! -L "$r" ]]; then HD_LIST+="${r#"$base"/}"$'\n'; HD_N=$((HD_N + 1)); fi
          done
        fi
      done
    fi
  done
  shopt -u nullglob dotglob
  set -f
  return 0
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
  local hp resolved owner rel st tracked t tn=0 rc differs=0
  FLOOR_REASON='unset'
  hp=$(trap - ERR; git "${git_dir_arg[@]}" config --get core.hooksPath 2>/dev/null || true)
  [[ -n "$hp" ]] || return 1
  case "$hp" in
    /*) resolved="$hp" ;;
    '~'*) resolved="$HOME${hp#\~}" ;;
    *) resolved="$toplevel/$hp" ;;
  esac
  resolved="${resolved%/}"
  # Compared with -ef where both sides exist, because git reports the toplevel
  # with its symlinks resolved (/private/var on macOS) while the config may
  # hold the path as it was typed (/var).
  owner=''
  if [[ "$resolved" == "$toplevel/.githooks" ]]; then owner="$toplevel"
  elif [[ "$resolved" == "$MAIN_ROOT/.githooks" ]]; then owner="$MAIN_ROOT"
  elif [[ -d "$resolved" && -d "$toplevel/.githooks" && "$resolved" -ef "$toplevel/.githooks" ]]; then owner="$toplevel"
  elif [[ -d "$resolved" && -d "$MAIN_ROOT/.githooks" && "$resolved" -ef "$MAIN_ROOT/.githooks" ]]; then owner="$MAIN_ROOT"
  else
    # A directory that is gone runs no hooks; one that is there is another tool's.
    [[ ! -d "$resolved" ]] || FLOOR_REASON='hookspath'
    return 1
  fi
  FLOOR_REASON='files'
  [[ -d "$FLOOR_SRC" ]] || return 1
  # Seven execs, measured at about 20 ms all together on bash 3.2, and the
  # cheapest exact answer available: bash's own `read -r -d ''` reads a byte at
  # a time and came out at 38 ms, `$(<file)` at 20 ms with the trailing
  # newlines dropped. If cmp is not on PATH at all, every comparison fails and
  # the floor reads as not armed, which is the safe direction.
  for rel in $FLOOR_RELPATHS; do
    [[ -x "$resolved/$rel" ]] || return 1
    rc=0; cmp -s "$resolved/$rel" "$FLOOR_SRC/$rel" || rc=$?
    # 1 means the bytes differ; anything else is a comparison that never ran.
    if [[ "$rc" -eq 1 ]]; then differs=1; elif [[ "$rc" -ne 0 ]]; then return 1; fi
  done
  # An untracked .d/00-mine or a modified 20-secrets means the hooks directory
  # in this checkout is not the one a PR reviewed. A session that wants to
  # change a hook does it through a PR from a checkout it does not commit from.
  #
  # Two conditions, because `git status` alone fails toward "clean": a planted
  # file that .gitignore or .git/info/exclude covers is invisible to it, and
  # the dispatcher runs the file anyway. So the set of REGULAR files on disk
  # must equal the set HEAD tracks, whatever the ignore rules say (a symlinked
  # hook is not a regular file and fails this too), AND status must be clean.
  hooks_dir_files "$resolved"
  tracked=$(trap - ERR; git -C "$owner" ls-tree -r --name-only HEAD -- .githooks 2>/dev/null || true)
  while IFS= read -r t; do
    [[ -n "$t" ]] || continue
    tn=$((tn + 1))
  done <<<"$tracked"
  [[ "$tn" -eq "$HD_N" ]] || return 1
  tracked=$'\n'"$tracked"$'\n'
  while IFS= read -r rel; do
    [[ -n "$rel" ]] || continue
    case "$tracked" in
      *$'\n'".githooks/$rel"$'\n'*) ;;
      *) return 1 ;;
    esac
  done <<<"$HD_LIST"
  st=$(trap - ERR; git -C "$owner" status --porcelain --untracked-files=all -- .githooks 2>/dev/null || true)
  [[ -z "$st" ]] || return 1
  # Whole and committed, but not the installed plugin's copy, as in every adopter
  # between a plugin update and its sync: armed when a merge vouches for the bytes,
  # and otherwise not confirmed, though not broken either (#913).
  if [[ "$differs" -eq 1 ]]; then
    FLOOR_REASON='copies'
    floor_is_merged || return 1
  fi
  # Last, because it is the one failure a re-render cannot fix and because the
  # remedy for a floor that is simply not there is to arm it, not to upgrade.
  FLOOR_REASON='gitversion'
  git_version_ok || return 1
  FLOOR_REASON=''
  return 0
}
# A checkout whose core.hooksPath is only unset or dead is armed here, when the
# command would move a branch: the arming script refuses to overwrite another
# tool's hooks, and says what it did to nobody, since this hook's output is its
# decision. Then the floor is read again, once.
floor_is_armed_now() {
  if floor_is_armed; then return 0; fi
  [[ "$FLOOR_REASON" == unset && "$MOVES" -eq 1 && -f "$SELF_DIR/arm-git-hooks.sh" ]] || return 1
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
      arm_suffix+=" The git-hook floor is armed but not intact here: one of its vendored files is missing, not executable, edited, or not committed yet, so git is not enforcing the policy. Restore and commit it: $render (house doctor reports what is wrong with it)." ;;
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
    plumbing_scan "git $body"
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
  local why="the main checkout is the one every peer session and the user hold"
  [[ "$MAIN_ROOT" == "$toplevel" ]] || why="this command also changes directory in a way this hook cannot read ('$DIR_UNREAD'), and that may be the main checkout, which every peer session and the user hold"
  deny "Refusing '$CREATES': $why. Branch in a worktree: enter one through the harness's worktree tool (inside the Bash sandbox a manual \`git worktree add\` fails read-only), or run: git worktree add -b <branch> <path> origin/<default>. ${QUOTED_TEXT_HINT} (house rule: treat git state as shared across sessions)"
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
  args_tokens "$GV_ARGS"; n="${#toks[@]}"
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
    plumbing_scan "$clause"
    dir_target_scan "$clause"
  done <<<"$CLAUSES"
  alias_scans
}
# What the policy speaks to. <in_set> is 0 for a payload cwd the command does not
# touch, where only what is refused in every checkout counts.
run_branch_scans() {
  local in_set="$1"
  if [[ "$in_set" -eq 1 && -n "$CREATES" ]] && [[ "$MAIN_ROOT" == "$toplevel" || -n "$DIR_UNREAD" ]]; then
    worktree_create_deny
  fi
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

# ── Edit, Write, MultiEdit, NotebookEdit ─────────────────────────────────
# EVERY path under the repo's .githooks/ is refused, not only the lock-listed
# ones: the scaffold the repo owns (.githooks/pre-commit.d/20-secrets) runs
# inside the same dispatcher and an unmanaged .d file added here is exactly
# what floor_is_armed reads as "not intact". Same for anything under the git
# directory. The repo root is compared with -ef, not as a string prefix: git
# reports the toplevel with its symlinks resolved (/private/var on macOS) while
# the tool payload carries the path as the session spelled it (/var).
# The path tests are case-INSENSITIVE, because the default macOS volume is:
# `.GITHOOKS/pre-push` and `.githooks/pre-push` are one file there, and a
# case-sensitive match saw only the second. The patterns spell each letter
# both ways, so the offsets they give index the path as written, with no
# process spent lowercasing it (an MCP call can carry hundreds of paths).
run_file_scan() {
  local fp="$file_norm" pre root rel parent phys tphys target
  local parents link dest hops=0 seen=$'\n'
  # git's per-user config can define an alias or core.hooksPath for every repo
  # on this machine, this one included, and neither the checker nor the floor
  # can see it. Editing it from inside an adopted checkout is refused.
  for target in "${HOME:-}/.gitconfig" "${XDG_CONFIG_HOME:-${HOME:-}/.config}/git/config"; do
    case "$target" in /*) ;; *) continue ;; esac
    if [[ "$fp" == "$target" ]] \
       || { [[ -e "$fp" ]] && [[ -e "$target" ]] && [[ "$fp" -ef "$target" ]]; }; then
      deny "Refusing to write '$fp': it is git's per-user config, which can set core.hooksPath or define an alias for every repository on this machine, including this one (house.json at $toplevel). Nothing in the repo would show the change. Set what you need with an explicit git config command in the repo, or ask house doctor what the floor reads."
    fi
  done
  case "$fp" in
    */.[gG][iI][tT]/*|*/.[gG][iI][tT])
      pre="${fp%%/.[gG][iI][tT]*}"; root="$pre"
      if { [[ -d "$root" ]] && [[ "$root" -ef "$toplevel" ]]; } \
         || { [[ -n "$COMMON_DIR" ]] && [[ "$fp" == "$COMMON_DIR"/* ]]; }; then
        deny "Refusing to write '$fp': it is inside the git directory, where the git-hook floor that enforces this repo's branch policy is wired (house.json at $toplevel). Change a hook through a PR from a checkout you do not commit from; house render --apply restores the vendored ones only while the github module is on (with it off, render restores nothing), and house doctor reports what is wrong."
      fi ;;
    */.[gG][iI][tT][hH][oO][oO][kK][sS]/*|*/.[gG][iI][tT][hH][oO][oO][kK][sS])
      pre="${fp%%/.[gG][iI][tT][hH][oO][oO][kK][sS]*}"; root="$pre"
      rel=".githooks${fp:$((${#pre} + 10))}"
      if [[ -d "$root" ]] \
         && { [[ "$root" -ef "$toplevel" ]] || { [[ -d "$MAIN_ROOT" ]] && [[ "$root" -ef "$MAIN_ROOT" ]]; }; }; then
        deny "Refusing to write '$rel': it is part of the git-hook floor that enforces this repo's branch policy (house.json at $toplevel), and an edited or added hook file makes the floor untrusted for every command after it. Change a hook through a PR from a checkout you do not commit from; house render --apply restores the vendored ones only while the github module is on (with it off, render restores nothing)."
      fi ;;
  esac
  # A path that reaches the floor through a symlink spells neither .githooks
  # nor .git, so the tests above cannot see it. Resolve the parent directory
  # physically (cd -P) and compare the directory itself: the parent of the
  # path as given (the kernel's reading, where `link/..` climbs out of the
  # link's target), of the path as normalized (where `nosuch/..` is harmless),
  # and, when the file itself is a symlink, of every hop of its chain, since a
  # write through it lands where the last hop points. Only for a path that
  # says "hook" or ".git" somewhere or that the prefilter saw a symlink on,
  # because this costs processes and an ordinary source file whose NAME
  # merely holds "git" (src/gitlab-client.ts) should not pay them.
  case "$fp$file_symlinked" in *[hH][oO][oO][kK]*|*.[gG][iI][tT]*|*1) ;; *) return 0 ;; esac
  parents="${file_abs%/*}"$'\n'"${fp%/*}"
  for link in "$file_abs" "$fp"; do
    while [[ -L "$link" && "$hops" -lt 40 ]]; do
      dest=$(trap - ERR; readlink "$link" 2>/dev/null || echo '')
      [[ -n "$dest" ]] || break
      case "$dest" in /*) link="$dest" ;; *) link="${link%/*}/$dest" ;; esac
      parents+=$'\n'"${link%/*}"
      hops=$((hops + 1))
    done
  done
  while IFS= read -r parent; do
    [[ -n "$parent" ]] || parent='/'
    [[ "$seen" != *$'\n'"$parent"$'\n'* ]] || continue
    seen+="$parent"$'\n'
    phys_of "$parent"; phys="$PHYS"
    [[ -n "$phys" ]] || continue
    # The checkout's own git directory is named here as well: git reports the
    # common dir relative (`.git`) outside a linked worktree, which blanks
    # COMMON_DIR, and a plainly named link to .git has no text to match.
    for target in "$toplevel/.githooks" "$MAIN_ROOT/.githooks" "$toplevel/.git" "$COMMON_DIR"; do
      [[ -n "$target" && -d "$target" ]] || continue
      phys_of "$target"; tphys="$PHYS"
      [[ -n "$tphys" ]] || continue
      # Compared without regard to case, as the text tests above are.
      shopt -s nocasematch
      if [[ "$phys" == "$tphys" || "$phys" == "$tphys"/* ]]; then
        deny "Refusing to write '$fp': it resolves into $target, which is part of the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Change a hook through a PR from a checkout you do not commit from; house render --apply restores the vendored ones only while the github module is on (with it off, render restores nothing)."
      fi
      shopt -u nocasematch
    done
  done <<<"$parents"
  return 0
}

# ── Deciding one checkout ────────────────────────────────────────────────
MAIN_ROOT=''; COMMON_DIR=''

# The file modes can decide hundreds of targets in one call (an MCP tool's
# path-like strings), and past the 5 s timeout the call is refused with no
# reason, or let through on a CLI older than 2.1.295, which ignores
# hooks.json's onFailure. So a repo is resolved with git once per
# invocation (the memo below), and a directory is resolved with builtins
# alone, never a process.
# Parallel indexed arrays, since bash 3.2 has no associative ones; the memo
# holds one entry per repo, so scanning it stays short.
MEMO_KEYS=(); MEMO_TOP=(); MEMO_COMMON=(); MEMO_MAIN=(); MEMO_KEY=''
# Sets PHYS to directory $1 with every symlink resolved, or to nothing when
# it cannot be entered: cd in this shell and back, where a subshell would
# cost a fork per directory.
phys_of() {
  local here="$PWD"
  PHYS=''
  if cd -P -- "${1:-/}" >/dev/null 2>&1; then
    PHYS="$PWD"
    cd -- "$here" >/dev/null 2>&1 || cd / || true
  fi
}
# Sets MEMO_KEY to a name for the repo git would find from directory $1: the
# nearest physical ancestor holding a .git entry, which is where git's own
# discovery stops. A directory inside a git directory, where git reports no
# toplevel, keys on itself. A missing or unreadable directory falls back to
# the payload cwd, as decide_for_target does.
repo_memo_key() {
  local p
  if [[ -z "$1" ]]; then MEMO_KEY='cwd:'; return 0; fi
  phys_of "$1"; p="$PHYS"
  if [[ -z "$p" ]]; then MEMO_KEY='cwd:'; return 0; fi
  case "$p/" in */.[gG][iI][tT]/*) MEMO_KEY="d:$p"; return 0 ;; esac
  while [[ -n "$p" && ! -e "$p/.git" ]]; do p="${p%/*}"; done
  MEMO_KEY="r:${p:-/}"
}
# Records what decide_for_target found for MEMO_KEY: the toplevel of an
# adopted repo (with its common dir and main root), or nothing.
memo_put() {
  [[ "$MODE" != bash ]] || return 0
  MEMO_KEYS+=("$MEMO_KEY"); MEMO_TOP+=("$1"); MEMO_COMMON+=("${2:-}"); MEMO_MAIN+=("${3:-}")
}

# The file modes' decision, once the repo is known to be adopted.
decide_file_mode() {
  if [[ "$MODE" == toolong ]]; then
    deny "Refusing this $tool_name call: it names a path of $PATH_BYTES bytes, longer than $PATH_MAX_BYTES bytes, the largest PATH_MAX of any platform this hook supports, so no OS can resolve it and this hook cannot tell whether it reaches the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Give the path in its real, shorter form."
  fi
  if [[ "$MODE" == toolarge ]]; then
    deny "Refusing this $tool_name call: its input is too large to check in time: it holds too many path-like strings (the scan stopped at its ${SCAN_BUDGET_MS} ms budget, under this hook's timeout, which would end the check with no decision), so this hook cannot tell whether it writes into the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Split the call into smaller ones."
  fi
  if [[ "$MODE" == unreadable ]]; then
    deny "Refusing this tool call: its payload could not be parsed as a tool call (empty or malformed JSON, or a Bash or Monitor command that is not a string), so this hook cannot tell which tool it is or whether it disables the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Retry the call; if it keeps failing, report the payload the harness sent."
  fi
  if [[ -z "$file_path" ]]; then
    deny "Refusing this $tool_name call: its payload names no path (file_path, or notebook_path for NotebookEdit, is missing, empty, or not a string), so this hook cannot tell whether it writes into the git-hook floor that enforces this repo's branch policy (house.json at $toplevel). Retry with the target given as a path string."
  fi
  run_file_scan
}
decide_for_target() {
  local dir="${1/#\~/$HOME}"
  # Disarmed while resolving: a bad guess here is a fail-open by design, and
  # the trap armed by an earlier target must not turn it into a crash-deny.
  trap - ERR

  # The file modes decide many targets per call; a repo already resolved in
  # this invocation is not asked again.
  local memo_i
  if [[ "$MODE" != bash ]]; then
    repo_memo_key "$dir"
    for ((memo_i = 0; memo_i < ${#MEMO_KEYS[@]}; memo_i++)); do
      if [[ "${MEMO_KEYS[$memo_i]}" == "$MEMO_KEY" ]]; then
        [[ -n "${MEMO_TOP[$memo_i]}" ]] || return 0
        toplevel="${MEMO_TOP[$memo_i]}"; COMMON_DIR="${MEMO_COMMON[$memo_i]}"
        MAIN_ROOT="${MEMO_MAIN[$memo_i]}"
        trap crashed ERR
        decide_file_mode
        return 0
      fi
    done
  fi

  # One rev-parse for the toplevel, the shared git directory and the branch.
  # `--git-common-dir` and `--abbrev-ref HEAD` always print a line (an unborn
  # HEAD prints "HEAD" and exits non-zero, which is fine); `--show-toplevel`
  # prints NOTHING when git is run from inside a .git directory. So a
  # three-line answer carries a toplevel and a two-line answer does not, which
  # is exactly the "not a repo for our purposes" case the fallback wants.
  local probe='' rest
  git_dir_arg=(-C "${payload_cwd:-.}")
  if [[ -n "$dir" ]]; then
    # Successive -C compose and an absolute second path still wins, so a
    # RELATIVE target resolves against the payload cwd. One that is not a repo
    # falls back to that directory (#1).
    git_dir_arg+=(-C "$dir")
    probe=$(trap - ERR; git "${git_dir_arg[@]}" rev-parse --show-toplevel --git-common-dir --abbrev-ref HEAD 2>/dev/null || true)
    case "$probe" in
      *$'\n'*$'\n'*) ;;
      *) probe=''; git_dir_arg=(-C "${payload_cwd:-.}") ;;
    esac
  fi
  if [[ -z "$probe" ]]; then
    probe=$(trap - ERR; git "${git_dir_arg[@]}" rev-parse --show-toplevel --git-common-dir --abbrev-ref HEAD 2>/dev/null || true)
  fi
  # Deliberate fail-open, not an error: a non-repo dir is not our business.
  case "$probe" in
    *$'\n'*$'\n'*)
      toplevel="${probe%%$'\n'*}"; rest="${probe#*$'\n'}"
      COMMON_DIR="${rest%%$'\n'*}"; branch="${rest#*$'\n'}" ;;
    *) memo_put ''; return 0 ;;
  esac
  [[ -n "$toplevel" ]] || { memo_put ''; return 0; }

  # A linked worktree shares one config and one .githooks with the checkout
  # that created it, so both the arming advice and the file scan have to know
  # where that is. git reports an ABSOLUTE common dir exactly then; a relative
  # one (`.git`, `../.git`) is relative to the process cwd, not the toplevel,
  # and can only mean this checkout's own git directory, which the file scan
  # already recognises by its path.
  MAIN_ROOT="$toplevel"
  case "$COMMON_DIR" in
    /*/.git) if [[ -d "${COMMON_DIR%/.git}" ]]; then MAIN_ROOT="${COMMON_DIR%/.git}"; fi ;;
  esac
  case "$COMMON_DIR" in /*) ;; *) COMMON_DIR='' ;; esac

  # POLICY: house.json as it is on HEAD, not as the working tree has it. One
  # Write to the working-tree file used to turn every layer off; an edit now
  # only counts once it has landed on the branch through a PR. The working
  # tree is read only when HEAD carries no house.json at all, which is a repo
  # adopting house before its first commit.
  # --no-replace-objects, because a replace ref (refs/replace/<sha>) rewrites
  # what `git show HEAD:house.json` returns without touching a commit or a
  # branch: one `git replace` and HEAD reads as "direct". The plumbing scan
  # refuses the verb too; this is the belt.
  local house_json='' house_src="HEAD:house.json"
  house_json=$(trap - ERR; git --no-replace-objects "${git_dir_arg[@]}" show HEAD:house.json 2>/dev/null || true)
  if [[ -n "$house_json" ]]; then
    :
  elif [[ -f "$toplevel/house.json" ]]; then
    house_src="$toplevel/house.json (HEAD carries none yet)"
    house_json=$(trap - ERR; cat "$toplevel/house.json" 2>/dev/null || true)
  else
    # Absent means the repo has not adopted house; that is fail-open, not an
    # error (ADR 0002).
    memo_put ''
    return 0
  fi
  [[ -n "$house_json" ]] || { memo_put ''; return 0; }

  # One jq pass for the whole manifest: the github module's switch, then the
  # policy, then the protected list, then the carve-outs, separated by a
  # record-separator line. An adopted repo whose manifest cannot be parsed gets
  # a refusal, not a silently disarmed guard: existence signals adoption, so
  # unreadable policy is treated like a crash. The switch goes FIRST and is a
  # fixed token, `off` only for the JSON literal false at
  # modules.github.enabled (ADR 0017); a missing key, a string, null, or a
  # `modules` of the wrong shape all read `on`. No value from the file can
  # move a line into another field: a string holding a control character (a
  # newline, the separator) is unreadable, and so is a file holding anything
  # but exactly one JSON document.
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
  memo_put "$toplevel" "$COMMON_DIR" "$MAIN_ROOT"

  # The repo has adopted house. Arm the crash trap: an unexpected failure from
  # here on denies with a message that says so, instead of exiting non-zero
  # (which Claude Code treats as non-blocking, i.e. the guard silently vanishes
  # exactly when it matters). Every command substitution past this line disarms
  # the trap in its own subshell, or a failing git lookup would print the
  # crash-deny JSON into a variable instead of to stdout. The EXIT trap stays
  # armed for the rest of the run: a fatal error never fires ERR.
  trap crashed ERR
  trap crashed_on_exit EXIT

  # carveOuts: glob patterns, shell `case` semantics (`*` crosses `/`); schema
  # in plugins/house/schema/house.schema.json.
  carve_out_reason_suffix=""
  if [[ -n "$carve_outs" ]]; then
    local list
    list=$(trap - ERR; printf '%s' "$carve_outs" | tr '\n' ' ')
    carve_out_reason_suffix=" (paths matching a house.json carveOuts glob are exempt: ${list% })"
  fi
  arm_suffix=''

  # TEST HOOK ONLY: lets the harness plant a deliberate internal failure
  # inside the guarded region, after the policy read, to exercise the ERR
  # trap's crash-deny path. Never set in normal operation.
  if [[ "${HOUSE_TEST_CRASH:-}" == "1" ]]; then
    false
  fi

  # The floor's OWN protection runs in any adopted repo, before the policy
  # gate below: `branchPolicy: direct` says who decides which BRANCH may
  # move, and is no reason to let a session unarm core.hooksPath, edit a
  # vendored hook, write a replace ref or commit into a repository it names rather than enters. A repo
  # is adopted for this purpose whenever house.json is on HEAD at all.
  if [[ "$MODE" != bash ]]; then
    decide_file_mode
    return 0
  fi
  run_early_scans

  # The rest is what the policy speaks to. No deference to a repo-local guard:
  # every matching PreToolUse hook runs and the strictest decision wins, so two
  # guards are safe (#580, ADR 0020).
  [[ "$branch_policy" != direct ]] || return 0
  run_branch_scans "$2"
  return 0
}

# ── Decide ───────────────────────────────────────────────────────────────
# Sets GIT_ROOT to the directory holding the first `.git` component (in any
# case) of the absolute path $1, or to nothing when it has none.
git_component_root() {
  local rest="${1#/}/" seg acc=''
  GIT_ROOT=''
  while [[ -n "$rest" ]]; do
    seg="${rest%%/*}"; rest="${rest#*/}"
    case "$seg" in .[gG][iI][tT]) GIT_ROOT="${acc:-/}"; return 0 ;; esac
    acc+="/$seg"
  done
}

# Decides the file target prep_file_target read. git run from inside a git
# directory reports no toplevel, so a target in ANOTHER repo's .git (spelled
# out, or through a plainly named link such as `gl -> .git`) used to fall
# back to the cwd's repo and pass. When the path as normalized, or else as
# physically resolved, has a .git component, the repo that component belongs
# to is decided as well, adopted or not.
decide_file_target() {
  local fdir link dest parent phys hops=0
  fdir="${file_path%/*}"
  case "$fdir" in /*) ;; *) fdir='' ;; esac
  # A parent that does not exist (`nosuch/..`) names no repo; the normalized
  # one does.
  if [[ -n "$fdir" && ! -d "$fdir" ]]; then fdir="${file_norm%/*}"; fdir="${fdir:-/}"; fi
  GIT_ROOT=''
  if [[ -n "$file_path" ]]; then
    git_component_root "$file_norm"
    if [[ -z "$GIT_ROOT" ]]; then
      link="$file_abs"
      while [[ -L "$link" && "$hops" -lt 40 ]]; do
        dest=$(trap - ERR; readlink "$link" 2>/dev/null || echo '')
        [[ -n "$dest" ]] || break
        case "$dest" in /*) link="$dest" ;; *) link="${link%/*}/$dest" ;; esac
        hops=$((hops + 1))
      done
      parent="${link%/*}"
      phys_of "${parent:-/}"; phys="$PHYS"
      if [[ -n "$phys" ]]; then git_component_root "$phys/${link##*/}"; fi
    fi
  fi
  local git_root="$GIT_ROOT"
  decide_for_target "$fdir" ''
  if [[ -n "$git_root" ]]; then decide_for_target "$git_root" ''; fi
  return 0
}

if [[ "$MODE" == file ]]; then
  # An overlong path is unreadable: decided against the payload cwd, since
  # the path itself cannot be resolved.
  if [[ "$path_too_long" -eq 1 ]]; then MODE='toolong'; decide_for_target '' ''; exit 0; fi
  decide_file_target
  exit 0
fi

# An unreadable payload is decided against the hook's own working directory.
if [[ "$MODE" == unreadable ]]; then
  decide_for_target '' ''
  exit 0
fi

# MCP tools have no standard path field, so every string anywhere in
# tool_input, and every object key (a map from path to content), that looks
# like a path (is a file: URI, holds a `/`, or starts with `.` or `~`) is read
# the way an Edit's file_path is, after a leading `file:` URI scheme and its
# authority (`file:///p`, `file://host/p`, `file:/p`) are dropped. A relative
# one is read against the payload cwd and, when it differs, the project
# directory the harness names. A multi-line string is content, not a path,
# and is skipped. Nothing path-like means nothing to check.
if [[ "$MODE" == mcp ]]; then
  # Each line carries two one-character tags. The first is `0` for a string
  # that names a floor marker (.git, .githooks, hook, in any case, or a file:
  # URI still holding a percent escape), `1` otherwise, so the sort puts the
  # strings most likely to hit first under the time budget. The second is `u`
  # for a string that was a file: URI, which is percent-decoded below, and `p`
  # for the rest.
  if ! mcp_paths=$(jq -r '[.tool_input | ((.. | strings), (.. | objects | keys[]))
        | select((contains("\n") or contains("\r")) | not)
        | test("^file:"; "i") as $u | sub("^file:(//[^/]*)?"; ""; "i")
        | select($u or contains("/") or startswith(".") or startswith("~"))
        | (if test("\\.git|hook"; "i") or ($u and contains("%")) then "0" else "1" end)
          + (if $u then "u" else "p" end) + .] | unique | .[]' \
        <<<"$payload" 2>/dev/null); then
    exit 0
  fi
  project_dir="${CLAUDE_PROJECT_DIR:-}"
  case "$project_dir" in /*) [[ "${project_dir%/}" != "${payload_cwd%/}" ]] || project_dir='' ;; *) project_dir='' ;; esac
  while IFS= read -r mcp_path; do
    [[ -n "$mcp_path" ]] || continue
    # Out of time: refuse outright while a string still unchecked has a .git
    # or .githooks path component (after file: decoding), whatever repo it or
    # the cwd is in; otherwise refuse in any adopted repo seen so far, else in
    # the cwd's. A marker that is only a substring (`src/hooks/`, `webhook`,
    # `.gitkeep`) is left to adoption. The marked strings sort first, so the
    # look stops at the first unmarked one.
    if scan_over_budget; then
      mcp_rest="$mcp_path"
      while [[ "${mcp_rest:0:1}" == 0 ]]; do
        mcp_tag="${mcp_rest:1:1}"; mcp_rest="${mcp_rest:2}"
        if [[ "$mcp_tag" == u && "$mcp_rest" == *%* ]]; then
          mcp_rest="${mcp_rest//\\/\\\\}"; mcp_rest="${mcp_rest//%/\\x}"
          printf -v mcp_rest '%b' "$mcp_rest" 2>/dev/null || true
        fi
        case "$mcp_rest" in
          .[gG][iI][tT]|.[gG][iI][tT]/*|*/.[gG][iI][tT]|*/.[gG][iI][tT]/*|\
          .[gG][iI][tT][hH][oO][oO][kK][sS]|.[gG][iI][tT][hH][oO][oO][kK][sS]/*|\
          */.[gG][iI][tT][hH][oO][oO][kK][sS]|*/.[gG][iI][tT][hH][oO][oO][kK][sS]/*)
            deny "Refusing this $tool_name call: its input is too large to check in time (the scan stopped at its ${SCAN_BUDGET_MS} ms budget, under this hook's timeout, which would end the check with no decision), and a string not yet checked names a .git or .githooks path. Split the call into smaller ones." ;;
        esac
        IFS= read -r mcp_rest || break
      done
      MODE='toolarge'
      for ((memo_j = 0; memo_j < ${#MEMO_KEYS[@]}; memo_j++)); do
        if [[ -n "${MEMO_TOP[$memo_j]}" ]]; then toplevel="${MEMO_TOP[$memo_j]}"; decide_file_mode; fi
      done
      decide_for_target '' ''
      exit 0
    fi
    mcp_tag="${mcp_path:1:1}"; mcp_path="${mcp_path:2}"
    # %XX to the byte it names, with builtins: backslashes doubled first so
    # %b reads only the escapes made here.
    if [[ "$mcp_tag" == u && "$mcp_path" == *%* ]]; then
      mcp_path="${mcp_path//\\/\\\\}"; mcp_path="${mcp_path//%/\\x}"
      printf -v mcp_path '%b' "$mcp_path" 2>/dev/null || true
    fi
    [[ -n "$mcp_path" ]] || continue
    # shellcheck disable=SC2088 # the literal tilde is what is being matched
    case "$mcp_path" in "~") mcp_path="${HOME:-}" ;; "~/"*) mcp_path="${HOME:-}/${mcp_path#"~/"}" ;; esac
    mcp_bases=('')
    case "$mcp_path" in /*) ;; *) [[ -z "$project_dir" ]] || mcp_bases+=("$project_dir/") ;; esac
    # Over-length: the OS cannot open it as a path, so it is content (a
    # minified file, one-line JSON) and is skipped. Only a server that
    # shortens it could make it a path, and that matters only when it points
    # at the floor, which the markers flag: a marked one is unreadable,
    # refused if the cwd's repo is adopted.
    path_bytes "$mcp_path"
    if (( PATH_BYTES > PATH_MAX_BYTES )); then
      case "$mcp_path" in
        *.[gG][iI][tT]*|*[hH][oO][oO][kK]*) MODE='toolong'; decide_for_target '' ''; MODE='mcp' ;;
      esac
      continue
    fi
    for mcp_base in "${mcp_bases[@]}"; do
      file_path="$mcp_base$mcp_path"
      prep_file_target || continue
      decide_file_target
    done
  done <<<"$mcp_paths"
  exit 0
fi

# Bash and Monitor: decide each checkout in the set once, and the payload cwd
# last where the command does not touch it, for what is refused in every one.
decide_command() {
  local i seen=$'\n' first=0
  read_command
  if [[ "$CWD_APART" -eq 1 ]]; then first=1; fi
  for ((i = first; i < ${#DIRS[@]}; i++)); do
    repo_memo_key "${DIRS[$i]}"
    # Outside any repo there is nothing to decide.
    case "$MEMO_KEY" in r:*) [[ -e "${MEMO_KEY#r:}/.git" ]] || continue ;; esac
    case "$seen" in *$'\n'"$MEMO_KEY"$'\n'*) continue ;; esac
    seen+="$MEMO_KEY"$'\n'
    decide_for_target "${DIRS[$i]}" 1
  done
  repo_memo_key "$payload_cwd"
  case "$seen" in *$'\n'"$MEMO_KEY"$'\n'*) ;; *) decide_for_target '' 0 ;; esac
}
decide_command

exit 0
