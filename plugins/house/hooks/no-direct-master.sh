#!/usr/bin/env bash
# PreToolUse hook (Bash, Monitor, Edit, Write, MultiEdit, NotebookEdit, and
# every MCP tool, of which it decides those whose name carries a write verb)
# for repos that have adopted house and opted a policy in via house.json. ADR 0013
# carries the reasoning; this header states the contract. MultiEdit stays in the matcher
# for older CLIs that still offer it: a tool name the harness never sends
# costs nothing. Also a PreSkillShellCommand hook, so a skill's inline Bash
# command gets a Bash call's decisions (Claude Code 2.1.332; older CLIs ignore
# the entry, #572).
#
# Since #58 this hook is NOT the branch guard. The guard is the git-hook floor
# the github module vendors (.githooks/pre-commit, pre-push,
# reference-transaction, armed through core.hooksPath), which runs inside git
# after the shell has resolved every variable, alias, refspec, remote and
# config key, so it sees the ref that is actually about to move. Eight review
# rounds on #1 and #34 established that a text scan cannot: the branch is
# known where git resolves it, not in the command's characters.
#
# What is left here is the small, enumerable set the floor cannot see, all of
# them ways to turn the floor OFF, plus the refusals that stand in for the
# floor while it is not there:
#   A. a disable literal: --no-verify and its abbreviations, -n on a commit,
#      any spelling of core.hooksPath, include.path / includeIf (a config
#      include can set hooksPath from outside the repo), git config injected
#      through the environment (GIT_CONFIG_*, --config-env, --exec-path,
#      GIT_EXEC_PATH), HUSKY=0, LEFTHOOK=0, a mutation of the floor's own
#      files, and the ref-writing plumbing that moves a protected branch or
#      rewrites an object (update-ref, symbolic-ref including a refs/remotes
#      spoof, branch -f/-M, push --delete, git replace and any refs/replace/
#      ref, which changes what HEAD:house.json even says), each one read in
#      the command and in the body of a configured alias the command runs
#      (one level), and a configured `!shell` alias refused outright. An alias
#      the command defines inline with `-c alias.<name>=` is not read beyond
#      the literals the command text itself shows (ADR 0017's residue)
#   B. an Edit/Write/MultiEdit whose file_path, or a NotebookEdit whose
#      notebook_path, is anywhere under the repo's
#      .githooks/ or under its git directory, in any case and through any
#      symlink or `..`, plus git's per-user config (~/.gitconfig,
#      $XDG_CONFIG_HOME/git/config), which can set hooksPath or an alias for
#      every repository on the machine with nothing in the repo to show it.
#      A target inside another repo's git directory is decided against THAT
#      repo. A file tool whose path is missing, empty or not a string is an
#      unreadable payload and is refused. An MCP tool (`mcp__*`) whose name
#      holds write, edit, create, move, rename, delete, remove, append,
#      patch, save, put, upload, update, copy, replace or insert, in any case,
#      has no standard path field, so every single-line string and object key
#      anywhere in its input that holds a `/` or starts with `.` or `~` (a
#      leading `file:` URI scheme dropped) gets the same file checks, a
#      relative one against both the payload cwd and CLAUDE_PROJECT_DIR
#   C. a commit on a protected branch, refused here so the agent reads one
#      sentence instead of a git hook's stderr; `git send-pack`, which no git
#      hook runs for at all, wherever the word follows a `git` in a clause; and,
#      only while the floor is NOT intact and armed
#      in this checkout, the rest of the branch-moving surface (push, merge,
#      rebase, cherry-pick, revert, am, commit-tree) by a literal grammar that
#      refuses what it cannot read
#   D. a branch-moving command aimed at a repository it NAMES rather than
#      enters, refused in BOTH modes: a `-C` target that is computed, missing
#      or bare (a bare mirror has no working tree, no house.json and no
#      floor), and any GIT_DIR=, GIT_WORK_TREE=, GIT_COMMON_DIR=, --git-dir or
#      --work-tree, where the git directory, the work tree, house.json and
#      core.hooksPath can each come from somewhere else
#   E. `git checkout -b/-B`, `git switch -c/-C/--create/--force-create`, and an
#      `--orphan` checkout or switch, anywhere in the command, refused when
#      the resolved target is the MAIN checkout of an adopted repo, unless the
#      whole command is one of two exact shapes aimed at a linked worktree of
#      that repo (`git -C <wt> ...`, or `cd <wt> && git ...`; see
#      e_worktree_shape): a workspace rule (git state is shared
#      across every peer session and the user), not a floor protection, so it
#      is allowed in a linked worktree, where it does not touch the checkout
#      anyone else is holding
#
# A and B and D run in EVERY repo that has house.json on HEAD, before the
# policy gate below: `branchPolicy: direct` says who decides which BRANCH may
# move, and is no reason to let a session unarm core.hooksPath or edit a
# vendored hook. Only C and E sit behind that gate.
#
# The github module off (ADR 0017): when `modules.github.enabled` is the JSON
# literal false in the same house.json the policy is read from, C and the
# floor's arming check and advice stand down, exactly as they do under
# `direct`, while A (alias bodies included), B, D and E keep running.
# Anything else at that key (a string, null, a missing key) leaves the module
# on, and a malformed file, one that is not exactly one JSON document, or one
# whose policy strings hold a control character is refused. Like the policy,
# the switch counts once committed on the checked-out commit, a feature
# branch or a detached HEAD included, and the working-tree file counts when
# HEAD has none; that is why A and D stay: the remote's branch protection is
# the ceiling.
#
# "Armed" (floor_is_armed) is verified against the plugin's own copy of the
# floor, never against literals in the command: core.hooksPath must resolve to
# this checkout's (or, in a linked worktree, the main checkout's) .githooks;
# each of the seven vendored files there must be executable and byte-identical
# to the plugin source; the set of regular files in that directory must be
# exactly the set HEAD tracks, so a planted file an ignore rule hides still
# breaks it; `git status` must report the hooks directory clean, untracked
# files included; and the git that will run the hooks must be 2.28 or newer,
# because reference-transaction (the only hook that sees a merge, rebase,
# amend, reset or update-ref) arrived there and without it the floor cannot
# cover history. A missing, stale, edited, symlinked, uncommitted or
# unwatchable floor is not a floor. That is why the disable list below is fast
# feedback only: the integrity check is the real guard.
#
# POLICY IS READ FROM HEAD, not the working tree: one Write to house.json used
# to turn every layer off. `git --no-replace-objects show HEAD:house.json`
# decides (a replace ref is another way to rewrite what HEAD says), and the
# working-tree file is consulted only when HEAD carries none (a repo adopting
# house before its first commit). A working-tree edit is then harmless until it
# lands on the protected branch through a PR, which is the whole point.
#
# One command is read more than once. The text cleanup below loses things the
# shell keeps, and correcting it in place hid commands it used to catch, so once
# the first reading has let a command through, the same scans read a corrected
# copy (reread_text, decide_again): first with a `#` that may be text no longer
# starting a comment, then, for a target whose floor is not armed, with a nested
# shell's `-c` string and an empty option value read as the shell reads them,
# and again with a quoted redirection target read so too. For one whose floor
# is armed, an empty option value is read that way for A and D alone, which
# refuse in every floor state. Then, again for A and D alone where it is armed,
# with the words around `git` divided as the shell divides them (#961). Where a
# comment ends in a backslash, or a `#` stands in a heredoc or a `${...}`, all of
# these run once more on a text that ends or drops the comment. A later reading
# can only add a refusal. That is up to a dozen readings of one command, so what
# keeps a long one inside the timeout is that a loop passes over a clause with no
# text its scans act on, and that the scans over the whole command run once per
# checkout in a reading. No scan is skipped for a command's length.
#
# Fails OPEN (allow, exit 0), as ADR 0002 requires, whenever: the tool is not
# one of the six or an MCP tool whose name carries a write verb; a Bash or
# Monitor command names no git, hook, HUSKY or
# LEFTHOOK text at all; the target is not inside a git repo; house.json is absent from HEAD and
# from the working tree (the repo has not adopted house); it sets
# "branchPolicy": "direct" (for the BRANCH refusals only, see A/B/D above); it
# turns the github module off (for C only, see above). A repo-local branch
# guard no longer makes it stand down (#580, ADR 0020): Claude Code runs every
# matching PreToolUse hook and the most restrictive decision wins, so two
# guards are safe. It also fails open silently wherever it never runs at all,
# which a bare, safe or restricted session, Cowork, and a cloud session without
# the plugin on the claude.ai account (repo and local settings install none
# there) do. That gap is why the floor exists. Native floor beside it: the
# protected-path check prompts on a write under .git or to .gitconfig in
# default mode, sends it to the classifier in auto mode and allows it in
# bypass mode, and worktree isolation refuses git aimed at the main checkout
# only while the session is isolated; .githooks is on neither list.
#
# Fails CLOSED (deny) when jq is missing (cannot parse the payload, so cannot
# tell a safe command from a dangerous one), when a file tool's payload names
# no path (in an adopted repo), when stdin is empty or does not parse as JSON
# (in the adopted repo the hook itself runs in, since the payload's cwd is
# unreadable too), when a Bash command is not a string (in the adopted repo
# the payload's cwd names), when an MCP scan outruns its time budget (in
# any repo while a string still unchecked has a .git or .githooks path
# component after file: decoding, see 16; otherwise in an adopted repo seen
# so far or an adopted payload cwd, so a string whose only marker is a
# substring such as `hook` never refuses where nothing adopted), when a file
# tool's path is longer than 4096 bytes (PATH_MAX_BYTES), or an MCP string
# that long names .git, .githooks or a hook (both in an adopted payload cwd;
# an unmarked over-length MCP string is content and skipped), when the policy
# JSON will not parse (or is not one document, or a policy string holds a
# control character), and on an unexpected internal failure after the policy
# has been read (the ERR trap below, and the EXIT trap beside it for a fatal
# shell error such as an unset variable, which never fires ERR).
#
# Accepted false denies, all in the safe direction, all pinned in
# tests/hooks/run.sh:
#   1. core.hooksPath (and include.path / includeIf, see 2) is refused in any
#      clause that holds a git token, an `=`-bearing token spelling the key, or
#      a key token whose NEXT token starts with `=` (the space-separated INI
#      form, `hooksPath = /x`, however it lands in the file); `git config
#      --get`/`--get-all`/`--get-regexp core.hooksPath` alone is readable (ask
#      `house doctor` for anything more), `git config --file <f> --get
#      core.hooksPath` is readable too because `--file` and its value are
#      stripped before this scan ever runs, and prose naming the key in a
#      clause with no git token and no assignment (a `gh issue create
#      --title`, an `echo`) passes
#   2. reading include.path / includeIf is refused along with writing it
#   3. any `-n`-bearing short flag in a clause that also holds the word
#      `commit`
#   4. a redirection to a path or to /dev/null in a clause that also names
#      .githooks; `2>&1`, `1>&2`, `>&1` and `>&2` are not redirections to
#      anywhere the floor lives, and pass
#   5. GIT_CONFIG_NOSYSTEM (harmless, but it is a GIT_CONFIG_ prefix)
#   6. `git replace` in every form, listing included: the verb rewrites what
#      every reader of an object sees, and no release flow needs it
#   7. while the floor is not armed: every git verb that is not one of git's
#      own command names, so a personal alias (`git lg`) is refused until the
#      floor is armed, even when it only reads
#   8. a push with NO refspec is refused from ANY branch unless
#      `push.default` is `current` or `nothing`, no `remote.<name>.push` is
#      set and `branch.<current>.merge` names no protected branch: an unset
#      push.default, `upstream`, `matching`, or an upstream on master can all
#      send a feature branch onto a protected one. `git push` and
#      `git push --tags` from a feature branch are therefore refused while the
#      floor is not armed; naming the branch or the tag is readable, except
#      that where any `remote.<name>.push` is set a refspec with no `:` is
#      refused from any branch and to any remote, `HEAD` and tags included,
#      and `<src>:<dst>` passes (#875). Under `push.default=upstream` (or
#      `tracking`) a refspec with no `:` whose branch tracks a protected branch
#      is refused too (a delete or `tag <name>` of that name included), and a
#      redirection or its target never counts as a refspec (#899).
#      From a protected branch a refspec of `HEAD` or `@` in any letter case (a
#      leading `+` allowed), or one that continues with `~`, `^` or `@{`, is
#      refused the same way, since it names the current branch by reference;
#      `HEAD:<feature>` and a branch such as `head-fix` are readable and pass
#      (#850)
#   9. a `git branch -f <protected>` quoted inside the message of a clause
#      that also holds the word `branch`: the plumbing scan gets a second pass
#      over text that kept -m, so that `git branch -m master old` (a rename of
#      a protected branch, whose argument the -m strip otherwise eats) is seen
#  10. a commit, push, send-pack or history verb under GIT_DIR=,
#      GIT_WORK_TREE=, GIT_COMMON_DIR=, --git-dir or --work-tree, even when
#      the target is this very checkout
#  11. in a repo on `branchPolicy: direct` the whole disable list still
#      applies (an Edit under .githooks, a hooksPath write, a replace ref)
#  12. an Edit or Write of ~/.gitconfig or $XDG_CONFIG_HOME/git/config from
#      inside an adopted checkout, whatever the edit was for
#  13. a configured `!shell` alias is refused on sight in every adopted
#      repo, armed or not, `direct` or with the github module
#      off, since its body is a script this hook cannot read
#  14. on git older than 2.28 an armed floor reads as unarmed, so every
#      unarmed refusal above applies in a repo that looks fully armed
#  15. an MCP write-verb tool any of whose single-line strings names a floor
#      path, even when that string is not where it writes (a note, a label)
#  16. an MCP input too large to check within the scan's time budget, in an
#      adopted repo, or anywhere while a string still unchecked has a .git or
#      .githooks path component (a large input naming the own .git of a repo
#      that never adopted house is refused too; one whose only marker is a
#      substring, even through a symlink into a floor, is left to adoption,
#      see the residue below)
#  17. the word send-pack anywhere after a `git` in a clause, armed or not, so
#      `git grep send-pack` and `git log --grep send-pack` too (#945)
#  18. a comment that only mentions a refused command, when a quote, a
#      backslash, a `$` or a backtick stands before it in its line or it is
#      between two quoted strings, or it holds a substitution and stands below
#      the start of a heredoc the shell expands (#961), and text behind a quoted
#      `#` (#940)
#  19. while the floor is not armed: text in a nested shell's `-c` string that
#      only mentions a refused command (#934), and text that glues a redirection
#      to the word git (`--body "git>log is odd"`)
#  20. a `cd` in a subshell still counts for the commands after it when a
#      backtick, a heredoc, a `case` or a parenthesis in a `${...}` stands in the
#      same command, so a commit after it can be read in the wrong checkout; and
#      for a commit behind a computed `cd`, which can land anywhere (#963)
# Deliberately NOT chased, because the floor covers it: a computed working
# directory (`cd "$d"`), a `popd`, a refspec the config supplies, xargs, and a
# git command inside a file this command runs. While the floor IS armed, a
# computed verb is not chased, and an alias is resolved exactly one level and
# never through a second alias. (A computed directory after `git -C` is
# different: on a commit, push or send-pack it is refused outright, see D.)
# Each was a scan here before #58 and each cost a seam. Known residue, all
# reported rather than guessed at: a nested shell whose name is computed or is
# another program's argument (`$SHELL -c`, `su -c`) or carries a version
# (`ksh93`, `bash-5.2`), one that reads its options after `< <(...)`, and one
# whose `$'...'` string spells its blanks as `\x20`; send-pack behind a
# separator that is escaped or inside a `${...}` (`git -C a\;b send-pack`); while
# the floor is not armed, a push that names no ref and redirects to a file such
# as "my log", behind a quoted string that holds a `>`; a `cd` that a `|` or a
# `&` puts in a subshell, one inside backticks, and one in a subshell inside a
# quoted string (`bash -c "(cd x); git commit"`), which count for the rest of the
# command; the line below one that ends in two backslashes, which is joined to
# it; while the floor is armed, an option value whose substitutions nest four
# deep; a repository named only by an option value the shell splits or computes
# (`git -C "a b" replace`), from outside any adopted one, since such a value is
# decided in the payload cwd; the git-send-pack program run by its path; a Bash mutation of ~/.gitconfig (the Edit
# tool route is refused, `>> ~/.gitconfig` is not on the literal list); a
# wildcard that never spells .githooks (`rm -rf .gith*`), after which the next
# call reads the floor as gone and refuses what it covered; an Edit through a
# symlink above the nearest directory holding .git, which the prefilter does
# not walk (a symlink named after neither git nor a hook BELOW it, or the file
# itself being one, goes to the physical check); a symlink chain longer than
# 40 hops; an MCP tool whose name carries none of the write verbs above (in
# any case), which the script ends after the name check; a path an MCP tool
# takes in a form that is not a plain single-line string or key (split across
# fields, percent-encoded outside a file: URI, or inside multi-line content),
# and a file: URI whose escapes decode to something %b does not (a malformed
# `%zz` stays literal); a git directory not
# named .git (`--separate-git-dir`, a worktree's gitdir) written from a cwd in
# another repo, since its path carries no marker and git run inside it names
# no toplevel; an Edit through a hard link to a floor file, which no path
# test can see (the edit changes the floor file's bytes, so the integrity
# check refuses every guarded command after it); past the time budget, an
# unchecked string that reaches the floor with no marker in its text (a
# plainly named symlink) while nothing adopted has been seen and the cwd is
# not adopted; past the time budget, a symlink whose name holds a marker
# substring (`hooklink -> .githooks`, `my.git -> .git`), pointing into an
# adopted repo's floor, named in an unchecked string while nothing adopted
# has been seen and the cwd is not adopted, since closing it needs a link
# walk per string, which costs the hook's timeout (a refusal with no
# reason under hooks.json's onFailure, a fail open on a CLI too old to read
# it) and denies system-link paths (/tmp, /var, /etc) in repos that never
# adopted the guard; a planted file more than
# three levels under the hooks directory, which no dispatcher can run; and
# `git config --file <path> --get core.hooksPath`, readable for the same
# reason `--get` alone is (see 1) because `--file` and its value never reach
# the scan, while the write form with `--file` is still refused on the key
# token itself.
#
# Worktree-aware: the payload cwd plus every LITERAL path after `git -C`, `cd`
# or `pushd` is a candidate target, and the command is decided once per
# candidate against THAT repo's toplevel, house.json and branch, over the
# clauses whose git command runs there. A `cd` in a subshell counts only up to
# its closing parenthesis, except for a clause behind a computed `cd` (#963, see
# scope_text and decide_command). Any candidate that refuses,
# refuses the call. A message or `-c` value never names a candidate: its whole shell
# word goes first, up to unquoted whitespace or an unquoted separator or
# redirect, so a command glued behind it is still decided (#154, see
# _strip_flag_args_blind). A linked worktree reads core.hooksPath from the main checkout's
# config, so the arming advice names the main checkout. Quote-aware: a
# message-bearing flag's value goes, then the quote characters, so
# `git commit -m "fix master bug"` on a feature branch cannot false-positive on
# the word "master" (the strip's direction is load-bearing, see
# _strip_flag_args). Carve-out aware: on a protected branch a commit is allowed
# anyway when EVERY path in the staged diff matches one of house.json's
# `carveOuts` globs under shell `case` semantics (`*` crosses `/`); an empty
# diff never satisfies one, since "nothing staged" is not evidence the change
# is carve-out-only.
#
# Reads the standard Claude Code PreToolUse JSON payload on stdin and emits a
# `permissionDecision: deny` object (exit 0) to refuse the tool call, or
# silently exits 0 to allow it. Bash 3.2 compatible (macOS ships 3.2 as
# /bin/bash): no associative arrays, no `mapfile`.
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
# be byte-identical to. Sits beside this hook inside the plugin, so a stale
# render (a floor from an older plugin version) reads as not armed.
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
# Backslashes go first, the way the shell reads them: a backslash-newline is a
# line continuation and vanishes; an escaped quote is a literal character that
# must NOT re-pair with the quotes around it, so it vanishes whole; every
# other backslash escapes the next character, which stays. A backslash
# anywhere in a word hid that word from every reader here (`--no-\verify`,
# `gi\t commit`), and deleting one can only merge characters into a word the
# scans then see, never split one apart.
# A long command with backslashes in it goes through one sed pass instead:
# each of the four substitutions below costs time quadratic in the text's
# length on macOS's bash 3.2 (a 20 KB command with an escaped quote every 70
# bytes took 9 s), so a 200 KB one outran the 5 s timeout (#467). tr maps the
# newlines to SOH so the sed can see them, and a command that already holds a
# SOH keeps the substitutions, since the map back would turn it into a newline.
# The sed applies the same four replacements in the same order, bytewise.
drop_backslashes() {
  local _soh=$'\x01'
  path_bytes "$cmd"
  if (( PATH_BYTES > 4096 )) && [[ "$cmd" == *\\* && "$cmd" != *$'\x01'* ]]; then
    cmd=$(trap - ERR; printf '%sx' "$cmd" | LC_ALL=C tr '\n' '\001' | LC_ALL=C sed \
        -e "s/\\\\$_soh//g" -e 's/\\"//g' -e "s/\\\\'//g" -e 's/\\//g' | LC_ALL=C tr '\001' '\n') || crashed
    # A pipe that died mid-stream would hand back a cut-short command, and the
    # cheap exit below would allow it; the trailing x proves the stream ended.
    [[ "$cmd" == *x ]] || crashed
    cmd="${cmd%x}"
  else
    cmd="${cmd//\\$'\n'/}"; cmd="${cmd//\\\"/}"; cmd="${cmd//\\\'/}"; cmd="${cmd//\\/}"
  fi
}
if [[ "$MODE" == bash ]]; then
  # As received, for the later readings (reread_text).
  cmd_raw="$cmd"
  drop_backslashes
  # The cheap exit for Bash, on the parsed command rather than the raw
  # payload, whose cwd or hook_event_name always names one of these words.
  case "$cmd" in
    *[gG][iI][tT]*|*[hH][oO][oO][kK]*|*HUSKY*|*LEFTHOOK*) ;;
    *) exit 0 ;;
  esac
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

# Remove flag-borne arguments (quoted or bare, `=`-joined or not) whose
# ALTERNATION is passed in, so their text can neither trigger nor defeat a
# match. Single-pass, not a shell parser. The flag must START a token, hence
# `(^|[[:space:]])` and the `\1` that puts the separator back: without it the
# -c of a directory named ...-council-audit-findings was read as the flag and
# the rest of the segment eaten as its value (#17). No boundary on the RIGHT,
# so git's attached form (`-mfix`) goes too: a flag's value is never a verb.
# A value that would EXPAND is never stripped: a double-quoted or bare value
# holding `$`, a backtick or `(` is code the shell will run, not prose, and
# this used to remove `-m "$(git push origin master)"` whole while the push
# inside ran (#1). A bare value also ends at a shell separator (`&`, `;`,
# `|`), not just at whitespace: `-mx&git switch -c f` used to lose the `&git`
# with the value, and the command behind it with the separator (#125). It
# ends at a redirect (`<`, `>`) too, which stays in view whole: `-mx>&2 -n` is
# one command, and a value that ate the `>` left a bare `&` for split_clauses
# to cut the `-n` away from its commit. A glued `&>` (or `&>>`) loses only its
# `&`, the one spelling split_clauses would read as a background.
# Under-stripping costs a false deny, over-stripping costs a bypass; both
# directions are pinned in tests/hooks/run.sh.
_strip_flag_args() {
  printf '%s' "$2" | sed -E "
    s/(^|[[:space:]])($1)=?[[:space:]]*'[^']*'/\1/g;
    s/(^|[[:space:]])($1)=?[[:space:]]*\"[^\"\`\$]*\"/\1/g;
    s/(^|[[:space:]])($1)=?[[:space:]]*[^[:space:]'\"\`\$(&;|<>]*&>/\1>/g;
    s/(^|[[:space:]])($1)=?[[:space:]]*[^[:space:]'\"\`\$(&;|<>]+/\1/g
    $_UNQUOTE_SED"
}
# The BLIND strip: the value is one shell WORD (bare characters, quoted spans,
# substitutions and parameter expansions in any mix, ending at unquoted
# whitespace) and it goes whole. Used only for target resolution, which fails
# in the opposite direction: a `cd <repo> &&` surviving inside a message value
# is parsed as the target, and a sibling repo on a feature branch is a
# fail-open (#1, review round 1). A word with no substitution also ends at
# an unquoted shell separator or redirect (`&`, `;`, `|`, `<`, `>`), bare or
# after a quoted span, which is where the shell ends it too: `-mx|git commit`
# and `-m "x"|git commit` used to lose the `|git` with the value, so the
# commit behind it was never decided (#154). A word holding an unquoted `$(`,
# backtick, `<(` or `>(`, or a double-quoted span holding `$(` or a backtick,
# keeps the old whitespace end from that point on: the `$( )` alternative
# stops at the first `)`, so a separator inside a nested substitution
# (`$(echo $(pwd);cd ../sib)`) would otherwise surface the `cd` behind it as a
# target. A separator BEFORE that point still ends the word. A glued `&>`
# after a word with no substitution loses only its `&`, as in
# _strip_flag_args.
_strip_flag_args_blind() {
  local q="'[^']*'|\"[^\"]*\"|\\\$\([^)]*\)|\\\$\{[^}]*\}|\`[^\`]*\`"
  local word="([^[:space:]'\"]|$q)" bare="([^[:space:]'\"&;|<>]|$q)"
  local subst="(\\\$\([^)]*\)|\`[^\`]*\`|\\\$\(|\`|[<>]\(|\"[^\"]*(\\\$\(|\`)[^\"]*\")"
  printf '%s' "$2" | sed -E "
    s/(^|[[:space:]])($1)=?[[:space:]]*$bare*$subst$word*/\1/g;
    s/(^|[[:space:]])($1)=?[[:space:]]*$bare*&>/\1>/g;
    s/(^|[[:space:]])($1)=?[[:space:]]*$bare+/\1/g
    $_UNQUOTE_SED"
}
# Quote characters go, but not the tokens: a blind strip of every quoted span
# turns `git 'commit'` into `git `, which is a bypass. Trailing comments go.
_UNQUOTE_SED="s/['\"]//g; s/(^|[[:space:]])#.*\$//"
_unquote() { sed -E "$_UNQUOTE_SED"; }

# One clause per line: the text split on every shell separator, so a scan that
# walks clauses reads ALL of them and a command chained behind an innocent one
# is not missed (#1). Parentheses and backticks become SPACES, not clause
# breaks: a substitution closes with `)` glued to the last token and a space
# frees it, while a break there would move the rest of the command out of the
# clause. The substitution clears the ERR trap first, so a failing sed
# makes the assignment fail in this shell, where the trap denies; inherited
# under errtrace, the trap would print its deny into CLAUSES and the parent
# would carry on with no decision.
CLAUSES=''
# The split cache (see split_clauses) starts empty: the environment must not
# be able to plant a hit.
SPLIT_N=0; SPLIT_IN=(); SPLIT_OUT=()
# One sed pass, not `${c//pat/repl}`: on macOS's bash 3.2 each substitution
# costs about matches x length x length, and this runs about eleven times a
# call, so a 10 KB heredoc took a minute and the 5 s timeout blocked an
# ordinary command (#290). sed applies the same replacements in the same
# order, line by line, and none of them spans a newline. sed runs under
# LC_ALL=C, as tr (since folded into the sed) did: in a UTF-8 locale a byte
# that is not UTF-8 stopped tr with "Illegal byte sequence", and the clauses
# after it were lost.
# The same text is split again and again in one call (the scanned text, the
# plumbing text and the target text are one string unless the command carries a
# message flag, and every candidate re-reads the whole command), and a process
# costs about 8 ms here and far more under an exec-scanning endpoint agent
# (#460). The split is a pure function of its argument, so a result is kept by
# the exact text that produced it and reused; only a split that succeeded is
# kept, and a failing one runs, and fails, every time.
split_clauses() {
  local nl=$'\\\n' soh=$'\x01' i rc
  # The lookup compares bytes: `==` on a long text costs about five times
  # as much in a UTF-8 locale on bash 3.2, and it runs once per scan (#467).
  local LC_ALL=C
  for ((i = 0; i < ${SPLIT_N:-0}; i++)); do
    if [[ "${SPLIT_IN[$i]}" == "$1" ]]; then CLAUSES="${SPLIT_OUT[$i]}"; return 0; fi
  done
  # A bare `&` is the backgrounding operator and is a clause break; `>&`, a
  # stream-duplicating redirection (2>&1, 1>&2, >&1, >&2), is not one, and the
  # `&` split must not cut it in half. Protected first with a control
  # character no shell text carries, and restored once the splits are done.
  # `|&` is a pipe that carries stderr too: one break, not the `&` and `|`
  # splits cutting it into two with an empty clause between (#147).
  # Restored by the last sed command, as `\&`: in a replacement a bare `&`
  # means "the matched text".
  CLAUSES=$(trap - ERR; printf '%s' "$1" | LC_ALL=C sed \
      -e "s/>&/>$soh/g; s/||/$nl/g; s/|&/$nl/g; s/&&/$nl/g; s/;/$nl/g; s/&/$nl/g; s/|/$nl/g" \
      -e "s/[()\`]/ /g" -e "s/$soh/\\&/g")
  rc=$?
  if [[ "$rc" -eq 0 ]]; then
    i="${SPLIT_N:-0}"; SPLIT_IN[$i]="$1"; SPLIT_OUT[$i]="$CLAUSES"; SPLIT_N=$((i + 1))
  fi
  return "$rc"
}

cmd_safe=''; cmd_plumb=''; cmd_for_target=''
# Sets the three texts the scans read from $cmd. Returns 1 if a sed failed.
strip_texts() {
  local rc=0
  # The scanned text keeps `-c` values: `-c core.hooksPath=` is exactly what
  # the disable list has to see. The cost is a `-c` value carrying spaces,
  # whose tail is read as the verb; the floor catches that commit.
  cmd_safe=$(trap - ERR; _strip_flag_args '-m|--message|-F|--file' "$cmd") || rc=1
  # `git branch -m <protected>` is a rename of a protected branch, and the -m
  # strip above eats its argument before the plumbing scan can see it. So the
  # plumbing scan gets a second pass over text that kept -m, restricted to
  # `branch` clauses (see run_scans).
  cmd_plumb=$(trap - ERR; _strip_flag_args '--message|-F|--file' "$cmd") || rc=1
  # Target resolution reads the blind strip, `-c` included, so neither prose
  # nor a config value can steer which checkout is decided.
  cmd_for_target=$(trap - ERR; _strip_flag_args_blind '-m|--message|-F|--file|-c' "$cmd") || rc=1
  return "$rc"
}
if [[ "$MODE" == bash ]]; then strip_texts || true; fi

# ── The later readings: text the first one hides (#934, #940, #941, #946) ─
# The first reading, above, loses what the shell does not: a quoted or escaped
# `#` reads as a comment, a nested shell's `-c` string as git's config value,
# an empty quoted word as nothing, and a quoted redirection target as several
# words. Correcting those in the text above made earlier versions allow
# commands it refuses, so the scans run again over a corrected copy instead,
# after the first reading has allowed the call: a later reading can only add a
# refusal.
#
# reread_text <kind> <text> sets REREAD to <text>, a command as received, its
# backslashes and quotes still in it, rewritten for one more reading:
#   hash   a `#` that may not start a comment becomes `_`: one right behind a
#          quote or a backslash; one with the same quote character somewhere
#          before and after it, since a quoted string has one at each end; and
#          one with a quote, a backslash, a `$` or a backtick before it in its
#          line, which covers `a\ #1` and `${x:- #1}`. Counting quotes would be
#          wrong for `echo '"' " #1"`, so a real comment behind one of these is
#          read as well.
#   words  a nested shell's `-c` is dropped, so the grammar reads its string;
#          an empty or blank quoted word becomes `.`, which every reader takes
#          as the option's value.
#   redir  `words`, and a redirection target that would come apart into several
#          words becomes `_`. That can start at a quoted `>` and take in the
#          command behind it, so `words` is read without it first.
#   empty  the option values of `words` alone.
#   note   a comment ends at its newline when a backslash stands before it, where
#          every other reading joins the two lines. And a `#` is text in a line
#          that also holds a substitution, beside a heredoc the shell expands,
#          and anywhere in a command where a `${` is still open at a newline
#          (#961).
#   split  the words around `git` as the shell divides them: a redirection is no
#          part of the word it touches, and none stands between git and its verb;
#          a value of one of git's own options that would come apart becomes `.`;
#          and the `$` of `$'...'` or `$"..."` goes (#961).
# One sed over one line, newlines as SOH, as in drop_backslashes; a SOH or STX
# already in the command becomes `_`.
REREAD=''
reread_text() {
  local nl=$'\x01' b='[[:space:]]' q="['\"\\\\]*" lf=$'\n' prog='' c in sub val word opts plain odd dq
  local real=$'\x02' none git long
  none="\\\$?(\\\\*\"[[:space:]$nl]*\\\\*\"|\\\\*'[[:space:]$nl]*\\\\*')|\\\\$b"
  none="s/(^|[[:space:]$nl])($none)+([[:space:]$nl;|&<>)]|\$)/\\1.\\4/g"
  if [[ "$1" == hash ]]; then
    # The shell's blanks are the space and the tab: behind any other byte that is
    # not printable ASCII (a CR, a no-break space) a `#` is text.
    prog="s/\\\\$nl//g${lf}s/(['\"\\\\]|[^ -~"$'\t'"$nl])#/\\1_/g$lf"
    # Split at the first and the last of one quote character, and rejoin.
    for c in '"' "'"; do
      prog+="/$c.*$c/{
        h
        s/^[^$c]*$c(.*)${c}[^$c]*\$/\\1/
        s/(^|[[:space:]$nl])#/\\1_/g
        x
        s/^([^$c]*$c).*(${c}[^$c]*)\$/\\1\\2/
        G
        s/^([^$c]*$c)(${c}[^$c]*)\\n(.*)\$/\\1\\3\\2/
      }$lf"
    done
    # What is left is a comment only where nothing before it in its line could
    # make it text: STX keeps the first such `#` of each line.
    word="[^#[:space:]$nl'\"\\\\\$\`][^[:space:]$nl'\"\\\\\$\`]*"
    prog+="s/(^|$nl)(($word)?($b+$word)*$b+)?#/\\1\\2$real/g
      s/(^|[[:space:]$nl])#/\\1_/g
      s/$real/#/g"
  elif [[ "$1" == empty ]]; then
    prog="s/\\\\$nl//g$lf$none$lf$none"
  elif [[ "$1" == note ]]; then
    # The loop takes the first `#` of each line in turn. The hold space keeps the
    # command while a copy loses every ${...} that closes on its own line. Of two
    # comment lines in a row the last command sees only one, so it runs twice.
    prog="/(^|[^<])<<-?$b*[^-<[:space:]$nl'\"\\\\]/{
        :a
        s/(^|[[:space:]$nl])#([^$nl]*(\\\$\\(|\`))/\\1_\\2/g
        ta
      }
      h
      s/\\\$\\{[^{}$nl]*\\}//g
      s/\\\$\\{[^{}$nl]*\\}//g
      s/\\\$\\{[^{}$nl]*\\}//g
      /\\\$\\{[^$nl]*$nl/{
        g
        s/(^|[[:space:]$nl])#/\\1_/g
        h
      }
      g
      s/((^|[[:space:]$nl])#[^$nl]*)\\\\$nl/\\1$nl/g
      s/((^|[[:space:]$nl])#[^$nl]*)\\\\$nl/\\1$nl/g"
  else
    word="([^[:space:]$nl;|&<>'\"]|'[^']*'|\"[^\"]*\")"
    val="([^-+[:space:]$nl;|&<>'\"]|'[^']*'|\"[^\"]*\")$word*"
    # What may stand between the shell and its -c: options, each with or
    # without a value, and redirections.
    opts="($b+(${q}[-+]${q}[^-c[:space:]$nl'\"\\\\][^c[:space:]$nl]*|$q--[^[:space:]$nl]+)($b+$val)?|$b*[0-9]*&?[<>]+[&|!]?$b*$word+)*"
    # $(...) with two more levels inside it.
    in="[^()'\"\\\\\`]|\\\\.|'[^']*'|\"[^\"]*\"|\`[^\`]*\`"
    sub="\\(($in)*\\)"; sub="\\(($in|$sub)*\\)"; sub="\\\$\\(($in|$sub)*\\)"
    dq="([^\"\\\\\$]|\\\\.|$sub|\\\$|\`[^\`]*\`)*\""
    plain="[^[:space:]$nl;|&<>()'\"\\\\\`]|\\\\[^[:space:]]|'[^'[:space:]$nl()\`]*'|\"[^\"[:space:]$nl()\`]*\""
    odd="\\\\[[:space:]()\`]|'[^']*[[:space:]$nl()\`][^']*'|\\\\\"[^\"]*\"|\`[^\`]*\`|$sub|\\\$\\{[^}]*${b}[^}]*\\}"
    odd+="|\"([^\"\\\\[:space:]$nl()\`]|\\\\.)*([[:space:]$nl()\`]|$sub)$dq"
    prog="s/\\\\$nl//g
      /c$q$b+\\\$'/{
        s/\\\\n/$nl/g
        s/\\\\t/ /g
      }
      s/(s${q}h$q$opts)$b+$q-['\"\\\\A-Za-z]*c['\"\\\\A-Za-z]*$b+(\\\$(['\"]))?/\\1 \\9/g
      s/([<>]&?)!($b)/\\1\\2/g$lf"
    [[ "$1" != redir ]] || prog+="s/([<>]&?$b*)($plain)*($odd)($plain|$odd)*/\\1_/g$lf"
    prog+="$none$lf$none"
    if [[ "$1" == split ]]; then
      # An option value also comes apart at a separator, and vanishes when empty.
      odd+="|\\\\[;|&<>]|'[^']*[;|&<>][^']*'|\"[^\"]*[;|&<>][^\"]*\"|''|\"\""
      # A `-c` keeps a literal key, which push_hold would refuse a push without.
      long="C|-git-dir|-work-tree|-namespace|-super-prefix|-config-env|-attr-source"
      git="(^|[^A-Za-z0-9_.-])git$q($b+($q-(c|$long)$q$b+($plain)+|$q-($plain)*))*"
      c="(^|[[:space:]$nl;|&<>(=])\\\$"
      prog="s/\\\\$nl//g
        /$c'/{
          s/\\\\n/$nl/g
          s/\\\\t/ /g
        }
        s/$c(['\"])/\\1\\2/g
        s/&>/>/g
        s/>\\|/>/g
        /git([^$nl;|]*[^[:space:]$nl;|&<>}0-9][0-9]*)?[<>]/s/([^[:space:]$nl;|&<>}0-9][0-9]*)([<>])/\\1 \\2/g
        :a
        s/($git)$b+([0-9]*|\\{[A-Za-z_]+\\})[<>]+[&!]?$b*($plain|$odd)+/\\1/g
        s/($git$b+$q-c$q)$b+($plain)*($odd)($plain|$odd)*/\\1 a.b=_/g
        s/($git$b+$q-($long)$q)$b+($plain)*($odd)($plain|$odd)*/\\1 ./g
        s/($git$b+$q--[a-z-]+=)($plain)*($odd)($plain|$odd)*/\\1./g
        ta"
    fi
  fi
  REREAD=$(trap - ERR; printf '%s\nx' "$2" | LC_ALL=C tr '\001\002\n' '__\001' | LC_ALL=C sed -E "$prog" \
    | LC_ALL=C tr '\001' '\n') || crashed
  # The trailing line proves that the stream ended, as in drop_backslashes; its
  # newline is gone when the command ends in a backslash.
  [[ "$REREAD" == *x ]] || crashed
  REREAD="${REREAD%x}"; REREAD="${REREAD%$'\n'}"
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
# A file written by heredoc is hundreds of clauses that name no git, and each
# reading walks them all. So a loop over every clause passes over one that lacks
# every text its scans act on, before any scan splits it into words. That test
# must stay wider than what the scans read: a new literal in one needs its text in
# the loop's too.
#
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
# it, one per line). Returns 1 when the clause runs no git command (GV_BAD=0)
# or when it runs one whose verb is not a literal word (GV_BAD=1): while the
# floor is armed a computed verb is simply not chased, because the floor reads
# the ref the shell finally produces; while it is not, GV_BAD is refused.
GV_VERB=''; GV_ARGS=''; GV_BAD=0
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
  GV_VERB=''; GV_ARGS=''; GV_BAD=0
  if [[ "${2:-}" == args ]]; then args_tokens "$1"; else clause_tokens "$1"; fi
  n="${#toks[@]}"
  while [[ "$i" -lt "$n" ]]; do
    tok="${toks[$i]}"; i=$((i + 1))
    [[ "$tok" == git || "$tok" == */git ]] || continue
    while [[ "$i" -lt "$n" ]]; do
      tok="${toks[$i]}"; i=$((i + 1))
      case "$tok" in
        -c|-C|--git-dir|--work-tree|--namespace|--super-prefix|--config-env|--attr-source) i=$((i + 1)) ;;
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

# ── Target candidates ────────────────────────────────────────────────────
# The payload cwd is always a candidate; every LITERAL path after `cd`,
# `pushd` or `git -C` is another. A path the shell computes is simply not a
# candidate: guessing at it was the #34 seam, and the floor covers the
# checkout the command really lands in (a commit or push at a computed or bare
# target is refused outright by dir_target_scan). Each candidate carries the
# clauses whose git command runs there, so the release flow (commit in a
# worktree, come back to the shared checkout, git status) is not refused for a
# verb that belongs to another directory.
US=$'\x1f'
CANDIDATES=''
path_is_literal() {
  case "$1" in ''|-|*'$'*|*'`'*|*'{'*|*'}'*|*'*'*|*'?'*|*'['*) return 1 ;; esac
  return 0
}
# Where PATH lands when resolved from BASE: absolute or home-relative wins
# outright, relative is joined. Successive `-C` compose, which is git's rule.
compose_path() {
  case "$2" in
    /*|'~'*) printf '%s' "$2" ;;
    *) if [[ -n "$1" ]]; then printf '%s/%s' "$1" "$2"; else printf '%s' "$2"; fi ;;
  esac
}
# A clause whose directory came from a computed `cd` (#793) is listed in
# CD_COMPUTED with that argument, so a branch refusal there names the computed
# target instead of the payload cwd's repo. It changes the reason only.
CD_COMPUTED=''
# <mode> is empty but for a command scope_text reads. `scoped` is its text, where
# SUB_OPEN and SUB_CLOSE stand for the ends of a subshell, and a `cd` between
# them ends there (#963). `plain` is the ordinary text. Both list each clause as
# its bare words, so that decide_command can compare the two. The `<` keeps the
# strip of a flag's value from taking the word for one, as in `(git log -c)`.
SUB_OPEN=$'<\x02'; SUB_CLOSE=$'<\x03'
collect_candidates() {
  local text="$1" mode="${2:-}" dir='' clause toks i n tok cdir cdv='' ccv listed nl=$'\n'
  local kept open='' close='' depth=0 dirs=() cdvs=()
  CANDIDATES=''; CD_COMPUTED=''
  if [[ "$mode" == scoped ]]; then open="$SUB_OPEN"; close="$SUB_CLOSE"; fi
  split_clauses "$text"
  while IFS= read -r clause; do
    case "$clause" in *git*|*cd*|*pushd*|*"$SUB_OPEN"*|*"$SUB_CLOSE"*) ;; *) continue ;; esac
    clause_tokens "$clause"
    # Only a clause that names git is listed, so only its words are needed.
    case "$mode:$clause" in
      plain:*git*) clause="${toks[*]-}" ;;
      scoped:*git*)
        kept=()
        for tok in ${toks[@]+"${toks[@]}"}; do
          [[ "$tok" == "$open" || "$tok" == "$close" ]] || kept[${#kept[@]}]="$tok"
        done
        clause="${kept[*]-}" ;;
    esac
    n="${#toks[@]}"; i=0; listed="$nl"
    while [[ "$i" -lt "$n" ]]; do
      tok="${toks[$i]}"; i=$((i + 1))
      # Outside `scoped` these two are empty, which no word is.
      case "$tok" in
        "$open") dirs[$depth]="$dir"; cdvs[$depth]="$cdv"; depth=$((depth + 1)); continue ;;
        "$close")
          if [[ "$depth" -gt 0 ]]; then depth=$((depth - 1)); dir="${dirs[$depth]}"; cdv="${cdvs[$depth]}"; fi
          continue ;;
        cd|pushd)
          # A flag before the path (`cd -P <p>`, `cd --`) is not the path.
          while [[ "$i" -lt "$n" && "${toks[$i]}" != - && "${toks[$i]}" == -* ]]; do i=$((i + 1)); done
          if [[ "$i" -lt "$n" && ( -z "$open" || ( "${toks[$i]}" != "$open" && "${toks[$i]}" != "$close" ) ) ]]; then
            if path_is_literal "${toks[$i]}"; then
              dir=$(compose_path "$dir" "${toks[$i]}")
              case "${toks[$i]}" in /*|'~'*) cdv='' ;; esac
            else
              cdv="${toks[$i]}"
            fi
            i=$((i + 1))
          else
            dir='~'; cdv=''
          fi
          continue ;;
        git|*/git) ;;
        *) continue ;;
      esac
      cdir="$dir"; ccv="$cdv"
      while [[ "$i" -lt "$n" ]]; do
        tok="${toks[$i]}"
        case "$tok" in
          -C)
            if [[ $((i + 1)) -lt "$n" ]] && path_is_literal "${toks[$((i + 1))]}"; then
              cdir=$(compose_path "$cdir" "${toks[$((i + 1))]}")
              case "${toks[$((i + 1))]}" in /*|'~'*) ccv='' ;; esac
            fi
            i=$((i + 2)) ;;
          -c|--git-dir|--work-tree|--namespace|--super-prefix|--config-env|--attr-source) i=$((i + 2)) ;;
          -*) i=$((i + 1)) ;;
          *) break ;;
        esac
      done
      # Once per directory: the scans read every git in a clause, so a copy for
      # each one made the work grow with the cube of their number (#913). No
      # directory holds a newline: a clause is one line.
      case "$listed" in
        *"$nl$cdir$nl"*) ;;
        *) listed+="$cdir$nl"; CANDIDATES+="${cdir}${US}${clause}"$'\n' ;;
      esac
      [[ -z "$ccv" ]] || CD_COMPUTED+="${clause}${US}${ccv}"$'\n'
      # Walk on: a second git in this clause is its own command.
    done
  done <<<"$CLAUSES"
  return 0
}

# scope_text <text> sets SCOPED to <text>, a command as received, made ready for
# collect_candidates: a subshell's ends (`( )`, `$( )`, `<( )`, inside double
# quotes too) are SUB_OPEN and SUB_CLOSE, and every other parenthesis is a blank.
# Backslashes go as in drop_backslashes; a comment goes, and a `#` that is text
# and could be read as one becomes `_`; of nested quotes the outermost stay, so
# the strip of a message takes it whole. A message inside other quotes, as in
# `out="$(git commit -m 'a b')"`, would come apart there, so its text becomes `_`,
# as does a pattern of `grep -c`; what a `$( )` in it runs stays. Any other `-c`
# keeps its text, which can be a command. Returns 1, with SCOPED empty, for a
# command where no `cd` can sit in a subshell. SCOPE_SURE is 1 when every
# parenthesis was paired as the shell pairs them. A backtick, a heredoc, a
# `case`, a parenthesis in a `${...}` or an unclosed quote needs a real parser,
# and leaves it 0.
SCOPED=''; SCOPE_SURE=0
SCOPE_AWK='
  function put(s) { if (s != "") { printf "%s", s; last = substr(s, length(s)) } }
  function text(s) {
    if (hidden[d]) return
    gsub(/[()]/, " ", s); gsub(/[ \t]#/, " _", s); if (last ~ /[ \t\n]/) sub(/^#/, "_", s); put(s)
  }
  function push(c) { st[++d] = c; hidden[d] = 0 }
  function quote(c, s,  hide) {
    if (quoted == 0) put(s)
    hide = quoted > 0 && (length(r) == glued - 1 || flag_value())
    push(c); quoted++; hidden[d] = hide; if (hide) put("_")
  }
  function unquote(s) { if (hidden[d]) glued = length(r); d--; quoted--; if (quoted == 0) put(s) }
  # Does the quote just read open the value of a message flag, or of grep -c?
  function flag_value(  n, s) {
    n = length($0) - length(r) - 1; s = n > 200 ? substr($0, n - 199, 200) : substr($0, 1, n)
    return s ~ /(^|[ \t])(-m|--message|-F|--file)(=|[ \t]+)?[^ \t;&|<>(`]*$/ || s ~ /(grep|[ \t]rg)([ \t]+-[^ \t;&|<>(`]*)*[ \t]+-c[ \t]+$/
  }
  BEGIN { d = 0; st[0] = "t"; last = "\n"; sure = 1; quoted = 0 }
  /(^|[^A-Za-z0-9_])esac/ { sure = 0 }
  {
    r = $0; joined = 0; glued = 0
    while (r != "") {
      c = st[d]
      if (c == "s") re = "\047"; else if (c == "a") re = "[\047\\\\]"
      else if (c == "d") re = "[\"\\\\$`]"; else re = "[\047\"\\\\$`(){}<#]"
      if (!match(r, re)) { if (c ~ /[sad]/) { gsub(/\\/, "", r); text(r) } else put(r); break }
      s = substr(r, 1, RSTART - 1); k = substr(r, RSTART, 1); k2 = substr(r, RSTART, 2); r = substr(r, RSTART + 1)
      if (c ~ /[sad]/) { gsub(/\\/, "", s); text(s) } else put(s)
      if (k == "\\") {
        if (r == "") { joined = 1; break }
        k = substr(r, 1, 1); r = substr(r, 2)
        if (k !~ /[\047"\\]/) text(k)
      }
      else if (c == "s" || c == "a" || (c == "d" && k == "\"")) unquote(k)
      else if (k == "\047" || k == "\"") quote(k == "\"" ? "d" : "s", k)
      else if (k == "`") { sure = 0; put(k) }
      else if (k2 == "$(") { put("$ " open " "); push("p"); r = substr(r, 2) }
      else if (k2 == "${") { put(k2); push("b"); r = substr(r, 2) }
      else if (k2 == "$\047" && c != "d") { put("$"); quote("a", "\047"); r = substr(r, 2) }
      else if (k == "(" && c != "b") { put(" " open " "); push("p") }
      else if (k == ")" && c == "p") { d--; put(" " close_ " ") }
      else if (k == "(" || k == ")") { sure = 0; put(" ") }
      else if (k == "}" && c == "b") { d--; put(k) }
      else if (k == "<" && r ~ /^</) {
        if (r ~ /^<</) { put("<<<"); r = substr(r, 3) } else { sure = 0; put("<<"); r = substr(r, 2) }
      }
      else if (k == "#" && c != "b" && last ~ /[ \t\n;&|]/) { if (last ~ /[;&|]/) sure = 0; break }
      else if (k == "#") text(k)
      else put(k)
    }
    if (!joined) put("\n")
  }
  END { printf "%s", (sure && d == 0) ? "1" : "0" }'
scope_text() {
  SCOPED=''; SCOPE_SURE=0
  case "$1" in *[\(]*) ;; *) return 1 ;; esac
  case "$1" in *cd*|*pushd*) ;; *) return 1 ;; esac
  SCOPED=$(trap - ERR; printf '%s\n' "$1" | LC_ALL=C tr '\002\003' '__' \
    | LC_ALL=C awk -v open="$SUB_OPEN" -v close_="$SUB_CLOSE" "$SCOPE_AWK") || crashed
  # The verdict comes last, so its absence means the stream was cut short.
  case "$SCOPED" in *1) SCOPE_SURE=1 ;; *0) ;; *) crashed ;; esac
  SCOPED=$(trap - ERR; _strip_flag_args_blind '-m|--message|-F|--file|-c' "${SCOPED%?}") || crashed
  return 0
}

# ── A. The disable list ──────────────────────────────────────────────────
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
# that, so they are refused here on every git. Mode `all` reads every verb in
# the list; mode `branch` reads only `git branch`, over text whose -m value
# survived (`git branch -m master old`).
# A delete is deliberately NOT here: `git branch -D master` throws away a local
# ref the remote still has, and the floor allows it.
plumbing_scan() {
  local clause="$1" mode="$2" tok t need_flag flagged
  git_split "$clause" || return 0
  while :; do
    need_flag=-1
    case "$GV_VERB" in
      update-ref|symbolic-ref) if [[ "$mode" == all ]]; then need_flag=0; fi ;;
      push) if [[ "$mode" == all ]]; then need_flag=1; fi ;;
      branch) need_flag=1 ;;
      # A replace ref rewrites what every reader of an object sees, house.json
      # on HEAD included, with no commit and no ref move. The policy read above
      # passes --no-replace-objects; the verb itself is refused here, listing
      # included (accepted false deny: ask `git cat-file` instead).
      replace) if [[ "$mode" == all ]]; then floor_deny "git replace"; fi ;;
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
      k="${ent%%"$US"*}"; d="${ent#*"$US"}"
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

# ── B. Is the floor intact and armed for THIS candidate? ─────────────────
# Not "does the command mention hooksPath" but "is the floor there": the seven
# vendored files, byte-identical to the plugin's own copy, executable, clean in
# git's eyes, under a core.hooksPath this repo (or its main checkout) owns.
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
floor_is_armed() {
  local hp resolved owner rel st tracked t tn=0 rc differs=0
  FLOOR_REASON='hookspath'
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
  else return 1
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
  # Whole and committed, but not the installed plugin's copy: still not armed,
  # since nothing here vouches for the bytes, but not broken either (#913).
  FLOOR_REASON='copies'
  [[ "$differs" -eq 0 ]] || return 1
  # Last, because it is the one failure a re-render cannot fix and because the
  # remedy for a floor that is simply not there is to arm it, not to upgrade.
  FLOOR_REASON='gitversion'
  git_version_ok || return 1
  FLOOR_REASON=''
  return 0
}
# floor_is_armed reads only the checkout (its toplevel and main root), never
# the command, and nothing in a call changes the checkout, so a second
# candidate in the same checkout (`git -C <cwd> ...` from the cwd itself) takes
# the first one's answer instead of paying the config read, seven cmp and the
# two git calls again (#460).
FLOOR_N=0
floor_is_armed_once() {
  local key="$toplevel$US$MAIN_ROOT" i rc=0
  for ((i = 0; i < FLOOR_N; i++)); do
    if [[ "${FLOOR_KEY[$i]}" == "$key" ]]; then
      FLOOR_REASON="${FLOOR_WHY[$i]}"
      return "${FLOOR_RC[$i]}"
    fi
  done
  floor_is_armed || rc=$?
  FLOOR_KEY[$FLOOR_N]="$key"; FLOOR_WHY[$FLOOR_N]="$FLOOR_REASON"; FLOOR_RC[$FLOOR_N]="$rc"
  FLOOR_N=$((FLOOR_N + 1))
  return "$rc"
}
# The remedy sentence every not-armed refusal ends with, chosen by the reason.
set_arm_suffix() {
  local extra=''
  case "$FLOOR_REASON" in
    gitversion)
      arm_suffix=" git $GIT_VER has no reference-transaction hook, so the floor cannot cover history; upgrade git to 2.28 or newer." ;;
    hookspath)
      if [[ "$MAIN_ROOT" != "$toplevel" ]]; then
        extra=" (this is a linked worktree; core.hooksPath lives in the main checkout, so run it there)"
      fi
      arm_suffix=" The git-hook floor is not armed in this checkout; arm it: git config core.hooksPath \"$MAIN_ROOT/.githooks\"$extra (house render --apply also does this)." ;;
    files)
      arm_suffix=" The git-hook floor is armed but not intact here: one of its vendored files is missing, not executable, edited, or uncommitted, so git is not enforcing the policy. Restore it with house render --apply, and house doctor reports what is wrong with it." ;;
    copies)
      arm_suffix=" The git-hook floor's files here differ from the installed house plugin's copy, so this hook cannot confirm it; git may well be enforcing the policy. If this repo's hooks are newer than the plugin, update the plugin; if they are older, run house render --apply from a current plugin." ;;
    *) arm_suffix='' ;;
  esac
}

# ── C. The branch refusals, over this candidate's own clauses ────────────
# A branch refusal for a clause run after a computed `cd` (CD_COMPUTED) names
# that target, as dir_target_scan does for `git -C $d`: the branch and config
# just read are the payload cwd's, not the checkout the command lands in.
branch_deny() {
  local ent target
  if [[ -n "$CD_COMPUTED" ]]; then
    while IFS= read -r ent; do
      if [[ -n "$ent" && "${ent%"$US"*}" == "$clause" ]]; then
        target="${ent##*"$US"}"
        # The clause split turned `$(` into `$ `: say it was a substitution.
        case "$target" in *'$') target+='(...)' ;; esac
        deny "Refusing 'git $GV_VERB' with a computed git target ('$target'): this hook cannot tell which checkout it lands in, and a directory the shell builds has no floor it can verify. Use a literal path, or run the command from that checkout."
      fi
    done <<<"$CD_COMPUTED"
  fi
  deny "$1"
}
# The refusals an issue or pull request body most often sets off say so (#737,
# #972): the reader who ran no such command is told what to change.
QUOTED_TEXT_HINT="Text that only quotes this command, such as an issue, pull request or commit message body, trips this refusal too: put such a body in a file and pass it with the body-file flag (for example --body-file), so the command line does not carry it."
commit_decision() {
  local staged
  is_protected_branch "$branch" || return 0
  # A branch created earlier in the same call is where the commit lands, which
  # is the shape the refusal itself recommends.
  if [[ -n "$BRANCH_CREATED_AT" && "$BRANCH_CREATED_AT" -lt "$CLAUSE_IDX" ]]; then return 0; fi
  staged=$(trap - ERR; git "${git_dir_arg[@]}" diff --cached --name-only 2>/dev/null || true)
  if carve_out_satisfied "$staged"; then return 0; fi
  branch_deny "Refusing to commit on '$branch': this branch needs a PR. house.json at $toplevel requires a feature branch and a PR for this repo. Work in a worktree: enter one through the harness's worktree tool (inside the Bash sandbox a manual \`git worktree add\` fails read-only), or run: git worktree add -b kind/short-name ../${toplevel##*/}-kind-short-name, in a separate call, then commit there and open a PR. ${QUOTED_TEXT_HINT}${carve_out_reason_suffix}${arm_suffix}"
}
# Everything below runs ONLY while the floor is not intact and armed here.
# Armed, git itself reads the refs it is about to move and these scans could
# only add false denies (a tag push, a refspec the config supplies, an alias).

# A verb this hook cannot read. Refused rather than guessed at, because with
# no floor there is nothing behind it.
unreadable_deny() {
  local what="a computed git verb" floor='is not enforcing the policy in this checkout'
  [[ "$FLOOR_REASON" != copies ]] || floor='cannot be confirmed in this checkout'
  # After `-C $(...)` the clause split has freed the substitution's words, so
  # the "verb" read is one of them: name the target instead (#899).
  # shellcheck disable=SC2016 # a regex: the `$` is the literal one
  local sub='(^|[[:space:]])-C[[:space:]]+[^[:space:]]*\$([[:space:]]|$)'
  if [[ "${clause:-}" =~ $sub ]]; then
    deny "Refusing a git command with a computed git target ('\$(...)'): this hook cannot tell which checkout it lands in or which verb it runs, and the git-hook floor that would decide $floor. Use a literal path, or run the command from that checkout.${arm_suffix}"
  fi
  if [[ -n "${1:-}" ]]; then what="the git verb '$1', which is not one of git's own commands (an alias, or a typo)"; fi
  deny "Refusing $what: this hook cannot tell what it does to a protected branch, and the git-hook floor that would decide $floor. Aliases are never resolved here by design.${arm_suffix}"
}
# While the floor IS armed an unknown verb is the floor's business, and with
# the github module off nothing decides it, with one exception in every
# state: an alias body is text, and the disable literals in it (a
# `-c core.hooksPath=`, an `update-ref` on a protected branch) are exactly what
# the floor cannot see, because they run before git reaches a ref. So the body
# is looked up once, not resolved further, and read with the same two scans as
# a clause. A shell alias (`!...`) is a whole script and is refused instead.
alias_scan() {
  local verb="$1" body
  body=$(trap - ERR; git -C "$toplevel" config --get "alias.$verb" 2>/dev/null || true)
  [[ -n "$body" ]] || return 0
  case "$body" in
    '!'*)
      deny "Refusing 'git $verb': alias.$verb is a shell alias ($body), which is a script this hook cannot read and the git-hook floor never sees as text. Run the commands it stands for directly." ;;
  esac
  body=$(trap - ERR; printf '%s' "$body" | _unquote)
  # No git hook runs for send-pack (#945), so the armed floor does not see it
  # behind an alias either (#961). Unarmed, any alias is refused as unreadable.
  case " $body " in
    *[[:space:]]send-pack[[:space:]]*)
      if [[ "$branch_policy" != direct && "$github_module" != off ]] && floor_is_armed_once; then
        send_pack_deny 1
      fi ;;
  esac
  disable_scan "git $body"
  plumbing_scan "git $body" all
  return 0
}
# alias_scan over every verb in this candidate's clauses that is not one of
# git's own. Part of A, so it runs before the policy gate, in every adopted
# repo and every floor state: a `direct` policy or the github module off
# (ADR 0017) stands down the branch refusals, never the disable list, and an
# alias is the disable list typed under another name.
alias_body_scans() {
  local clause
  split_clauses "$CAND_TEXT"
  while IFS= read -r clause; do
    git_split "$clause" || continue
    while :; do
      verb_is_known "$GV_VERB" || alias_scan "$GV_VERB"
      git_next || break
    done
  done <<<"$CLAUSES"
  return 0
}
# The verbs that write history onto the current branch without the word
# `commit`. Carve-outs do not apply: a merge or a rebase has no staged diff to
# measure them against.
history_decision() {
  is_protected_branch "$branch" || return 0
  deny "Refusing 'git $GV_VERB' on '$branch': it writes onto a protected branch. house.json at $toplevel requires a feature branch and a PR for this repo.${arm_suffix}"
}
# A push is read by a literal grammar: every refspec token must be a literal
# that does not name a protected branch, and a push with no refspec at all from
# a protected branch is refused because push.default and remote.*.push decide
# what moves, as is a bare `HEAD` or `@`, which names that branch by reference.
# A tag push, and a feature-branch push from a protected checkout,
# are therefore allowed: the release flow needs the first and the sync agents
# need the second. The exceptions are refspecs with no `:`: all of them in a
# repo with any `remote.<name>.push` set (#875), and under
# `push.default=upstream` one whose branch tracks a protected branch (#899).
push_decision() {
  local tok part refspecs='' remote_seen=0
  local word nwords=0 target_next=0 bare='' rp pd up
  while IFS= read -r tok; do
    [[ -n "$tok" ]] || continue
    case "$tok" in
      --all|--mirror|--branches|--prune)
        deny "Refusing: '$tok' can move a protected branch without naming it (house.json at $toplevel). Push one feature branch by name and open a PR.${arm_suffix}" ;;
      # Every flag that takes a value, shortened or not (--push-option, --repo,
      # --receive-pack, --recurse-submodules, --exec): the shell can write the
      # value too many ways to tell its words from a remote or a refspec (#916).
      -o*|-[!-]*o*|--pu*|--re*|--e*)
        deny "Refusing a push with '$tok': without the git-hook floor, this hook cannot tell that option's value from a branch (house.json at $toplevel). Drop the option, or arm the floor and let git decide.${arm_suffix}" ;;
      # A redirection target that starts with `-` ends here too, so the word
      # after it counts.
      -*) target_next=0; continue ;;
    esac
    # git receives neither a redirection nor its target (#899): `word` is what
    # is left of the token, for the count and the no-destination checks. The
    # refspec checks below still read every token.
    word="$tok"
    if [[ "$target_next" -eq 1 ]]; then
      word=''; target_next=0
    else
      case "$tok" in
        *[\<\>]*)
          case "$tok" in *[\<\>]|*[\<\>]\&) target_next=1 ;; esac # the target is the next word
          word="${tok%%[<>]*}"
          case "$word" in *[!0-9]*) ;; *) word='' ;; esac ;; # nothing, or a descriptor
      esac
    fi
    [[ -z "$word" ]] || nwords=$((nwords + 1))
    if [[ "$remote_seen" -eq 0 ]]; then remote_seen=1; continue; fi
    refspecs+="$tok"$'\n'
    case "$word" in ''|*:*) ;; *) bare+="$word"$'\n' ;; esac
  done <<<"$GV_ARGS"
  while IFS= read -r tok; do
    [[ -n "$tok" ]] || continue
    case "$tok" in
      *'$'*|*'*'*|*'?'*|*'['*|*'{'*)
        deny "Refusing: '$tok' is not a literal refspec, so this hook cannot tell which branch the push moves (house.json at $toplevel). Name the branch, or arm the floor and let git decide.${arm_suffix}" ;;
    esac
    # `HEAD` and `@` with no destination name the current branch by reference,
    # so from a protected checkout they move it, exactly as a push with no
    # refspec does (#850). `HEAD:<feature>` names its destination and is read
    # below.
    # git resolves `head` on a case-insensitive filesystem, and a revision
    # suffix (`HEAD~0`, `@^0`, `@{0}`) still names the commit. `~`, `^` and
    # `@{` cannot appear in a ref name; a branch literally named `head` in some
    # letter case is the accepted cost, pushed from a protected checkout as
    # `head:head`. A `:` means a destination is named.
    case "${tok#+}" in
      *:*) ;;
      [Hh][Ee][Aa][Dd]|@|[Hh][Ee][Aa][Dd]'~'*|[Hh][Ee][Aa][Dd]'^'*|[Hh][Ee][Aa][Dd]'@{'*|'@~'*|'@^'*|'@{'*)
        if is_protected_branch "$branch"; then
          branch_deny "Refusing a push of '$tok' from protected branch '$branch': it names the branch you are on, so it moves '$branch' (house.json at $toplevel). Name the feature branch you mean, for example: git push -u origin <feature-branch>, or git push origin HEAD:<feature-branch>.${arm_suffix}"
        fi ;;
    esac
    # shellcheck disable=SC2086 # deliberate split of a colon-joined refspec
    for part in ${tok//:/ }; do
      part="${part#+}"; part="${part#refs/heads/}"; part="${part#heads/}"
      if is_protected_branch "$part"; then
        deny "Refusing: this push targets protected branch '$part' directly (house.json at $toplevel). Push a feature branch and open a PR.${arm_suffix}"
      fi
    done
  done <<<"$refspecs"
  # git sends a refspec with no `:` wherever `remote.<name>.push` maps its
  # source, from any branch (#875), and failing that, under
  # `push.default=upstream` (`tracking` is its old name), to the source
  # branch's `branch.<name>.merge` (#899).
  if [[ -n "$bare" ]]; then
    rp=$(trap - ERR; git "${git_dir_arg[@]}" config --get-regexp '^remote\..*\.push$' 2>/dev/null | head -1 || true)
    pd=$(trap - ERR; git "${git_dir_arg[@]}" config --get push.default 2>/dev/null || true)
    while IFS= read -r tok; do
      [[ -n "$tok" ]] || continue
      # Any remote's key counts, whichever remote is named (a URL can name it too).
      if [[ -n "$rp" ]]; then
        branch_deny "Refusing a push of '$tok' with no destination: ${rp%% *} is set, so git can send it to the branch that config names, a protected one included (house.json at $toplevel). Name the destination as <branch>:<branch> (a tag as <tag>:<tag>; delete with git push <remote> :<branch>).${arm_suffix}"
      fi
      case "$pd" in upstream|tracking) ;; *) continue ;; esac
      part="${tok#refs/heads/}"; part="${part#heads/}"
      up=$(trap - ERR; git "${git_dir_arg[@]}" config --get "branch.$part.merge" 2>/dev/null || true)
      up="${up#refs/heads/}"
      if [[ -n "$up" ]] && is_protected_branch "$up"; then
        branch_deny "Refusing a push of '$tok' with no destination: push.default=$pd sends it where branch.$part.merge says, protected branch '$up' (house.json at $toplevel). Name the destination as <branch>:<branch>.${arm_suffix}"
      fi
    done <<<"$bare"
  fi
  [[ "$nwords" -le 1 ]] || return 0
  if is_protected_branch "$branch"; then
    branch_deny "Refusing a push with no refspec from protected branch '$branch': push.default and remote.*.push decide what moves, and this hook cannot read them (house.json at $toplevel). Name the branch or tag you mean.${arm_suffix}"
  fi
  # From a FEATURE branch a push with no refspec is still a protected-branch
  # push whenever the config says so: `push.default=upstream` with
  # `branch.<current>.merge = refs/heads/master` sends the feature branch
  # straight onto master, and a `remote.<name>.push` refspec does it with no
  # upstream at all. Only `current` and `nothing`, with no remote.*.push, name
  # what moves in a way this hook can read. Unset is refused with them: git
  # before 2.0 defaulted to `matching` (every same-named branch, master
  # included) and 2.x defaults to `simple`, which follows the upstream.
  rp=$(trap - ERR; git "${git_dir_arg[@]}" config --get-regexp '^remote\..*\.push$' 2>/dev/null | head -1 || true)
  if [[ -n "$rp" ]]; then
    branch_deny "Refusing a push with no refspec: ${rp%% *} is set, so the config decides which branch moves and this hook cannot tell it is not a protected one (house.json at $toplevel). Name the branch and its destination, as <branch>:<branch>.${arm_suffix}"
  fi
  up=$(trap - ERR; git "${git_dir_arg[@]}" config --get "branch.$branch.merge" 2>/dev/null || true)
  up="${up#refs/heads/}"
  if [[ -n "$up" ]] && is_protected_branch "$up"; then
    branch_deny "Refusing a push with no refspec: branch.$branch.merge names protected branch '$up', so a push with no refspec can land there (house.json at $toplevel). Name the branch or tag you mean.${arm_suffix}"
  fi
  pd=$(trap - ERR; git "${git_dir_arg[@]}" config --get push.default 2>/dev/null || true)
  case "$pd" in
    current|nothing|simple) return 0 ;;
    '') branch_deny "Refusing a push with no refspec: push.default is unset, so git's own default (simple on git 2.x, matching before it) decides what moves and this hook cannot read it (house.json at $toplevel). Name the branch or tag you mean.${arm_suffix}" ;;
    *) branch_deny "Refusing a push with no refspec: push.default=$pd decides what moves, and this hook cannot tell it is not a protected branch (house.json at $toplevel). Name the branch or tag you mean.${arm_suffix}" ;;
  esac
}

# The add-only push check (#920). push_decision reads text whose `-c` values are
# stripped and whose parentheses are blanked, so three spellings pass it that
# can move a protected branch: config set by `-c`, a process substitution, and a
# redirection glued to the ref. This check runs only on a `git push` that
# push_decision let through, and it can only refuse: it records a reason in
# PUSH_HELD, which is denied once every other refusal has had its turn. Keep it
# apart from the text the other readers share: a change there to catch one of
# these spellings can hide a command they refuse today.
# It refuses a class rather than reading it, so harmless pushes are refused too:
# ADR 0013 lists them. Under an armed floor it does not run.
PUSH_HELD=''; PUSH_TEXT=''
# push_text_read sets PUSH_TEXT, once per call, to what $cmd holds anywhere:
#   conf  a `-c` whose key is in `push.`, `remote.` or `branch.`, quotes aside
#   key   a `-c` among git's own options whose key is not a literal
#   none  neither
# The newlines go first, so a quoted value that spans lines is one word. For
# `key`, every `-c` with a literal key is renamed `-C`, which also takes a value,
# and a `-c` still standing in the options after a `git` is one nobody can read.
push_text_read() {
  local q="['\"]*" sp='[[:space:]]+' w opt
  w="([^[:space:]'\"]|'[^']*'|\"[^\"]*\"|\\\$\(([^()]|\([^()]*\))*\)|\`[^\`]*\`)+"
  opt="($q-(C|c|-git-dir|-work-tree|-namespace|-super-prefix|-attr-source)$q($sp$w)?|$q-$w)"
  PUSH_TEXT=$(trap - ERR; printf '%s' "$cmd" | LC_ALL=C tr '\n' ' ' | LC_ALL=C sed -nE "
    h
    s/['\"]//g
    /(^|[^A-Za-z0-9_-])-c$sp([Pp][Uu][Ss][Hh]|[Rr][Ee][Mm][Oo][Tt][Ee]|[Bb][Rr][Aa][Nn][Cc][Hh])\./{
      s/.*/conf/p
      b
    }
    g
    s/(-$q)c($q$sp${q}[A-Za-z]['\"A-Za-z0-9-]*\.)/\1C\2/g
    /(^|[^A-Za-z0-9_.-])git$q($sp$opt)*$sp$q-${q}c$q([^A-Za-z0-9_-]|\$)/{
      s/.*/key/p
      b
    }
    s/.*/none/p")
}
push_hold() {
  local tok word part LC_ALL=C
  [[ -z "$PUSH_HELD" ]] || return 0
  # The word in front of a glued redirection is judged as a refspec is in
  # push_decision, for refusal alone: it is never counted as one.
  while IFS= read -r tok; do
    case "$tok" in *[\<\>]*) word="${tok%%[<>]*}" ;; *) continue ;; esac
    case "${word#+}" in
      *:*) ;;
      [Hh][Ee][Aa][Dd]|@|[Hh][Ee][Aa][Dd]'~'*|[Hh][Ee][Aa][Dd]'^'*|'@~'*|'@^'*)
        if is_protected_branch "$branch"; then word="$branch"; fi ;;
    esac
    # shellcheck disable=SC2086 # deliberate split of a colon-joined refspec
    for part in ${word//:/ }; do
      part="${part#+}"; part="${part#refs/heads/}"; part="${part#heads/}"
      if is_protected_branch "$part"; then
        PUSH_HELD="Refusing: this push names protected branch '$part' in front of a redirection, in '$tok' (house.json at $toplevel). Push a feature branch and open a PR.${arm_suffix}"
        return 0
      fi
    done
  done <<<"$GV_ARGS"
  [[ -n "$PUSH_TEXT" ]] || push_text_read
  case "$PUSH_TEXT" in
    none) ;;
    *)
      PUSH_HELD="Refusing a push with config on the command line: a '-c' in this command sets push.*, remote.* or branch.*, or a key this hook cannot read, and that config can send a push to a protected branch (house.json at $toplevel). Drop that '-c', or run it in a separate call if it is not the push's, or arm the floor and let git decide.${arm_suffix}"
      return 0 ;;
  esac
  case "$cmd" in
    *'<('*|*'>('*)
      PUSH_HELD="Refusing a push with a process substitution ('<(...)' or '>(...)') in the same command: without the git-hook floor, this hook cannot tell its words from a branch (house.json at $toplevel). Redirect to a file or use a pipe, or run the push in a separate call, or arm the floor and let git decide.${arm_suffix}" ;;
  esac
  return 0
}

# `git send-pack` is a push no git hook sees: pre-push runs for `git push` and
# for nothing else, so the floor cannot cover it, armed or not, and it is
# refused in both (#945). The verb walk misses it behind an option's empty
# value, in a nested shell, behind a glued redirection and in an inline alias
# (`-c alias.x=send-pack`), so this looks for the word anywhere after a `git` in
# the same clause: `git grep send-pack` goes too.
send_pack_deny() {
  local how=', which the floor sees.'
  [[ "$1" -eq 1 ]] || how=" and name the branch.${arm_suffix}"
  deny "Refusing 'git send-pack': git runs no hook for it (pre-push runs only for git push), so the git-hook floor, armed or not, cannot see the refs it moves (house.json at $toplevel). Use git push$how"
}
send_pack_scan() {
  local text found nl=$'\x01' re dq='s/"[^"]*"/_/g' sq="s/'[^']*'/_/g" test
  case "$cmd_safe" in *send-pack*) ;; *) return 0 ;; esac
  # Messages go, the quotes stay: a separator inside a quoted option value or a
  # substitution (`git -C "a;b" send-pack`) is no clause break, so the text is
  # read as it is and then with each kind of quoted span as one word.
  text=$(trap - ERR; _UNQUOTE_SED=''; _strip_flag_args '-m|--message|-F|--file' "$cmd") || crashed
  re="(^|[^A-Za-z0-9_.-])git([<>][^[:space:]$nl]*)?[[:space:]]([^;|&$nl]*[[:space:]=])?\\\$?send-pack([[:space:]$nl;|&<>)\`]|\$)"
  test="s/['\"]//g
    /$re/{
      s/.*/found/p
      q
    }
    g"
  found=$(trap - ERR; printf '%s' "$text" | LC_ALL=C tr '\n' '\001' | LC_ALL=C sed -nE "
    s/(^|[[:space:]$nl])#[^$nl]*//g
    s/[<>]&/>/g
    s/&>/>/g
    s/>\\|/>/g
    h
    $test
    $dq
    $test
    $sq
    $test
    $dq
    $sq
    s/\`[^\`]*\`/_/g
    s/\\\$\\([^()]*\\)/_/g
    s/\\\$\\([^()]*\\)/_/g
    $test") || crashed
  [[ -z "$found" ]] || send_pack_deny "$1"
  return 0
}

# E. Branching in the main checkout: a workspace rule, not a floor protection
# (git state is shared across every peer session and the user holding this
# checkout), so it sits behind the same policy gate as C and
# only fires on the MAIN checkout, never in a linked worktree. A command that
# branches in a linked worktree from the main checkout is let through only in
# the exact shapes e_worktree_shape reads (#112).
worktree_create_deny() {
  deny "Refusing '$1': the main checkout is the one every peer session and the user hold. Branch in a worktree: enter one through the harness's worktree tool (inside the Bash sandbox a manual \`git worktree add\` fails read-only), or run: git worktree add -b <branch> <path> origin/<default>. ${QUOTED_TEXT_HINT} (house rule: treat git state as shared across sessions)"
}
worktree_branch_create_scan() {
  local verb="$1" tok flag='' seen_dashdash=0
  while IFS= read -r tok; do
    if [[ "$seen_dashdash" -eq 1 ]]; then continue; fi
    case "$tok" in
      --) seen_dashdash=1; continue ;;
    esac
    case "$verb:$tok" in
      checkout:--orphan) flag="$tok" ;;
      switch:--create|switch:--force-create|switch:--orphan) flag="$tok" ;;
    esac
    if [[ -z "$flag" ]]; then
      case "$tok" in
        --*) : ;;
        # A short-flag cluster counts whether the create letter is alone or
        # glued to others or to the branch name: `-b`, `-qb`, `-bnewb` on
        # checkout, `-c`, `-cnewb` on switch all create a branch.
        -*)
          case "$verb" in
            checkout) case "$tok" in *b*|*B*) flag="$tok" ;; esac ;;
            switch) case "$tok" in *c*|*C*) flag="$tok" ;; esac ;;
          esac ;;
      esac
    fi
  done <<<"$GV_ARGS"
  [[ -n "$flag" ]] || return 0
  if [[ "${2:-}" == count ]]; then E_CREATES=$((E_CREATES + 1)); return 0; fi
  [[ "$MAIN_ROOT" == "$toplevel" ]] || return 0
  worktree_create_deny "git $verb $flag"
}

# True when the WHOLE command, read raw (not cmd_safe, whose -m strip can
# swallow a separator), is one of the two shapes that branch
# in a linked worktree, and nothing else: E then skips its refusal for this
# candidate. Anything else scans every clause, whichever directory it names,
# because a key read out of shell text can be steered (#112: a `cd` hidden in
# a -m or -c value, a subshell, `cd -` or `popd` after a literal `cd`, a git
# directory named by the environment).
#   A. one clause: `git -C <literal path> [global options] checkout|switch ...`
#   B. `cd [--] <literal path> && <clauses>`, every one of them a git command
# In both, the command is plain text: no `$`, backtick, parenthesis, brace or
# quote, no `;`, `|` or newline, and no `&` but the `&&` joins and a `>&` or
# `&>` redirect (a bare `&` backgrounds what precedes it, so what follows runs
# in the payload cwd). It has no other cd, pushd or popd, no other -C
# (switch's -C included), no global option but the few that cannot move the
# repository (-p, -P, --paginate, --no-pager, --no-replace-objects, the
# pathspec switches, --no-optional-locks, --no-advice), no GIT_DIR=,
# GIT_WORK_TREE=, GIT_COMMON_DIR=, --git-dir or --work-tree after the verb,
# and at most one branch-creating checkout or
# switch; and the path resolves to a linked worktree of THIS candidate's repo,
# never its main checkout.
E_CREATES=0
e_worktree_shape() {
  local re='^[[:space:]]*cd[[:space:]]+(--[[:space:]]+)?([^[:space:];&|<>]+)[[:space:]]*&&(.*)$'
  local raw="$cmd" amp path='' rest shape clause toks=() n i k tok clauses=0 probe top common
  case "$raw" in
    *'$'*|*'`'*|*'('*|*')'*|*'{'*|*'}'*|*'"'*|*"'"*|*';'*|*'|'*|*$'\n'*|*$'\r'*) return 1 ;;
  esac
  amp="${raw//>&/}"; amp="${amp//&>/}"; amp="${amp//&&/}"
  case "$amp" in *'&'*) return 1 ;; esac
  if [[ "$raw" =~ $re ]]; then
    shape=B; path="${BASH_REMATCH[2]}"; rest="${BASH_REMATCH[3]}"
  else
    shape=A; rest="$raw"
  fi
  split_clauses "$rest"
  while IFS= read -r clause; do
    clause_tokens "$clause"
    n="${#toks[@]}"
    [[ "$n" -gt 0 ]] || continue
    clauses=$((clauses + 1))
    [[ "${toks[0]}" == git ]] || return 1
    i=1
    if [[ "$shape" == A ]]; then
      [[ "$clauses" -eq 1 && "$n" -gt 3 && "${toks[1]}" == -C ]] || return 1
      path="${toks[2]}"; i=3
    fi
    while [[ "$i" -lt "$n" ]]; do
      case "${toks[$i]}" in
        -p|-P|--paginate|--no-pager|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks|--no-advice)
          i=$((i + 1)) ;;
        -*) return 1 ;;
        *) break ;;
      esac
    done
    if [[ "$shape" == A ]]; then
      case "${toks[$i]:-}" in checkout|switch) ;; *) return 1 ;; esac
    fi
    for ((k = i; k < n; k++)); do
      case "${toks[$k]}" in
        # --ignore-other-worktrees (or any prefix git accepts for it) can
        # reset the branch the main checkout has out from under it.
        cd|pushd|popd|-C|GIT_DIR=*|GIT_WORK_TREE=*|GIT_COMMON_DIR=*|--git-dir*|--work-tree*|--ig*) return 1 ;;
      esac
    done
  done <<<"$CLAUSES"
  [[ "$clauses" -ge 1 ]] || return 1
  path_is_literal "$path" || return 1
  case "$path" in -*) return 1 ;; esac
  E_CREATES=0
  split_clauses "$raw"
  while IFS= read -r clause; do
    git_split "$clause" || continue
    while :; do
      case "$GV_VERB" in
        checkout|switch) worktree_branch_create_scan "$GV_VERB" count ;;
      esac
      git_next || break
    done
  done <<<"$CLAUSES"
  [[ "$E_CREATES" -le 1 ]] || return 1
  path="${path/#\~/$HOME}"
  probe=$(trap - ERR; git -C "${payload_cwd:-.}" -C "$path" rev-parse --show-toplevel --git-common-dir 2>/dev/null || true)
  case "$probe" in *$'\n'*) ;; *) return 1 ;; esac
  top="${probe%%$'\n'*}"; common="${probe#*$'\n'}"
  case "$common" in /*/.git) ;; *) return 1 ;; esac
  [[ "${common%/.git}" -ef "$MAIN_ROOT" ]] || return 1
  [[ ! "$top" -ef "$MAIN_ROOT" ]]
}

# A, over the whole command, whichever directory each clause runs in. Runs in
# ANY repo that has adopted house, whatever its branchPolicy says and whoever
# else guards the branch: these are the ways to turn the floor off, and a repo
# on `direct` today is one merged PR away from `pr`.
run_early_scans() {
  local clause
  split_clauses "$cmd_safe"
  while IFS= read -r clause; do
    case "$clause" in
      *git*|*--no-veri*|*--config-env*|*--exec-path*|*GIT_*|*HUSKY=0*|*LEFTHOOK=0*|*commit*|\
      *[hH][oO][oO][kK]*|*[iI][nN][cC][lL][uU][dD][eE]*|*.[gG][iI][tT]*) ;;
      *) continue ;;
    esac
    disable_scan "$clause"
    plumbing_scan "$clause" all
    dir_target_scan "$clause"
  done <<<"$CLAUSES"
  # The second plumbing pass: `git branch -m <protected>` only.
  case "$cmd_plumb" in *branch*) ;; *) return 0 ;; esac
  split_clauses "$cmd_plumb"
  while IFS= read -r clause; do
    case "$clause" in *branch*) plumbing_scan "$clause" branch ;; esac
  done <<<"$CLAUSES"
  return 0
}

# The scans over the whole command (run_early_scans, E and send-pack) depend on
# its text and on the checkout, not on the directory a clause names. So each runs
# once per checkout in a reading, however many of its directories the command
# names: SCANNED lists the toplevels, and decide_command empties it.
SCANNED=''; scanned=0
BRANCH_CREATED_AT=''
CLAUSE_IDX=0
run_branch_scans() {
  local clause armed=0 n=0
  # With the github module off there is no floor to read and no arming advice
  # to give: E still runs below, and B and C stand down after it (ADR 0017).
  if [[ "$github_module" != off ]]; then
    if floor_is_armed_once; then armed=1; fi
    set_arm_suffix
  fi

  # E, over the WHOLE command (cmd_safe, not the blind-stripped CAND_TEXT: the
  # blind strip removes a bare `-c` for target resolution, which is also
  # switch's short create flag). Runs whatever this candidate's own clauses
  # say, unless the whole command is one of the two exact shapes that branch
  # in a linked worktree of this candidate's repo (e_worktree_shape).
  if [[ "$scanned" -eq 0 && ( "$cmd_safe" == *checkout* || "$cmd_safe" == *switch* ) ]] && ! e_worktree_shape; then
    split_clauses "$cmd_safe"
    while IFS= read -r clause; do
      case "$clause" in *checkout*|*switch*) ;; *) continue ;; esac
      git_split "$clause" || continue
      while :; do
        case "$GV_VERB" in
          checkout|switch) worktree_branch_create_scan "$GV_VERB" ;;
        esac
        git_next || break
      done
    done <<<"$CLAUSES"
  fi

  # The github module off in house.json: the same stand-down `branchPolicy:
  # direct` gives B and C at the policy gate, taken here instead so that E,
  # which is the claude-code module's workspace rule, keeps running.
  [[ "$github_module" != off ]] || return 0
  [[ "$scanned" -eq 1 ]] || send_pack_scan "$armed"

  # B and C, over this candidate's clauses only. First pass: the clause that
  # creates a branch, if any.
  BRANCH_CREATED_AT=''
  split_clauses "$CAND_TEXT"
  while IFS= read -r clause; do
    n=$((n + 1))
    git_split "$clause" || continue
    case "$GV_VERB" in
      checkout|switch)
        case $'\n'"$GV_ARGS" in
          *$'\n'-b$'\n'*|*$'\n'-B$'\n'*|*$'\n'-c$'\n'*|*$'\n'-C$'\n'*|*$'\n'--orphan$'\n'*)
            [[ -n "$BRANCH_CREATED_AT" ]] || BRANCH_CREATED_AT="$n" ;;
        esac ;;
    esac
  done <<<"$CLAUSES"
  CLAUSE_IDX=0
  while IFS= read -r clause; do
    CLAUSE_IDX=$((CLAUSE_IDX + 1))
    if ! git_split "$clause"; then
      if [[ "$armed" -eq 0 && "$GV_BAD" -eq 1 ]]; then unreadable_deny ''; fi
      continue
    fi
    while :; do
      # Armed, an unknown verb is the floor's business; its alias body was
      # already read by alias_body_scans.
      if [[ "$armed" -eq 0 ]] && ! verb_is_known "$GV_VERB"; then
        unreadable_deny "$GV_VERB"
      fi
      case "$GV_VERB" in
        commit) commit_decision ;;
        push) if [[ "$armed" -eq 0 ]]; then push_decision; push_hold; fi ;;
        send-pack) send_pack_deny "$armed" ;;
        merge|cherry-pick|revert|rebase|am|commit-tree)
          if [[ "$armed" -eq 0 ]]; then history_decision; fi ;;
      esac
      if ! git_next; then
        if [[ "$armed" -eq 0 && "$GV_BAD" -eq 1 ]]; then unreadable_deny ''; fi
        break
      fi
    done
  done <<<"$CLAUSES"
  return 0
}

# ── B for Edit/Write/MultiEdit/NotebookEdit ──────────────────────────────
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

# ── Deciding one candidate ───────────────────────────────────────────────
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
  CAND_TEXT="${2:-}"
  # Disarmed while resolving: a bad guess here is a fail-open by design, and
  # the trap armed by an earlier candidate must not turn it into a crash-deny.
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
    # RELATIVE candidate resolves against the directory the command runs in.
    # A target parsed out of a command is a GUESS, and a guess that is not a
    # repo falls back to that directory: before the fallback, prose naming a
    # path that does not exist pointed the check at nothing and a real commit
    # on a protected branch was allowed (#1).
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

  # A. The floor's OWN protection runs in any adopted repo, before the policy
  # gate below: `branchPolicy: direct` says who decides which BRANCH may
  # move, and is no reason to let a session unarm core.hooksPath, edit a vendored hook, write a
  # replace ref or commit into a repository it names rather than enters. A repo
  # is adopted for this purpose whenever house.json is on HEAD at all.
  if [[ "$MODE" != bash ]]; then
    decide_file_mode
    return 0
  fi
  # The `words` and `redir` readings stand in for a floor that is not there.
  # Where it is armed, git's hooks decide, on everything but send-pack and what
  # is refused in every state. For that, `empty` reads the empty option values
  # alone: the rest of `words` would refuse more in an armed repo than those
  # values hide.
  if [[ "$READING" == words || "$READING" == redir || "$READING" == empty ]]; then
    local armed=0
    if [[ "$github_module" != off ]] && floor_is_armed_once; then armed=1; fi
    if [[ "$READING" == empty && "$armed" -eq 0 ]]; then return 0; fi
    if [[ "$READING" != empty && "$armed" -eq 1 ]]; then
      [[ "$branch_policy" == direct ]] || send_pack_scan 1
      return 0
    fi
  fi
  case "$SCANNED" in *$'\n'"$toplevel"$'\n'*) scanned=1 ;; *) scanned=0; SCANNED+="$toplevel"$'\n' ;; esac
  [[ "$scanned" -eq 1 ]] || run_early_scans
  alias_body_scans
  [[ "$READING" != empty ]] || return 0
  # `split` reads what is refused in every state too, and the rest only where no
  # floor stands behind it. With the github module off that rest is E alone, which
  # would take a branch made in a computed worktree for one made here.
  if [[ "$READING" == split ]]; then
    if [[ "$github_module" == off ]] || floor_is_armed_once; then return 0; fi
  fi

  # B and C, the BRANCH refusals, are what the policy speaks to.
  [[ "$branch_policy" == "direct" ]] && return 0

  # No deference to a repo-local guard (the vendored script or a settings
  # entry). Claude Code 2.1.332 drops the whole settings.json on any schema
  # error, so neither the file nor the entry proves a repo guard runs, and
  # every matching PreToolUse hook runs with the strictest decision winning, so
  # two guards are safe (#580, ADR 0020).
  run_branch_scans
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

# Decides the command as cmd_safe, cmd_plumb and cmd_for_target now hold it, and
# cmd_scope as they were made from. Where a `cd` may sit in a subshell, the
# directories come from scope_text's reading (#963). It stands alone only if it
# is sure of every parenthesis and holds the very clauses of the ordinary text;
# else both are decided, so it can only add a refusal. Even then it does not know
# the directory of a clause behind a computed `cd`, so the ordinary reading
# decides those too: in `cd "$(cd <dir> && pwd)"` it names <dir>.
READING=first; cmd_scope="${cmd_raw:-}"
decide_command() {
  local plain_cands plain_computed computed line clause nl=$'\n'
  SCANNED="$nl"; DECIDED=()
  if ! scope_text "$cmd_scope"; then
    collect_candidates "$cmd_for_target"
    decide_candidates
    return 0
  fi
  collect_candidates "$cmd_for_target" plain
  plain_cands="$CANDIDATES"; plain_computed="$CD_COMPUTED"
  collect_candidates "$SCOPED" scoped
  if [[ "$CANDIDATES$CD_COMPUTED" != "$plain_cands$plain_computed" ]]; then
    computed="$nl$CD_COMPUTED"
    decide_candidates
    if [[ "$SCOPE_SURE" -eq 1 ]] && same_clauses "$cmd_for_target" "$SCOPED"; then
      CANDIDATES=''
      while IFS= read -r line; do
        clause="${line#*"$US"}"
        case "$computed" in *"$nl$clause$US"*) CANDIDATES+="$line$nl" ;; esac
      done <<<"$plain_cands"
      [[ -n "$CANDIDATES" ]] || return 0
      plain_cands="$CANDIDATES"
    fi
  fi
  CANDIDATES="$plain_cands"; CD_COMPUTED="$plain_computed"
  decide_candidates
}
# True when two texts hold the same clauses, word for word, SUB_OPEN and SUB_CLOSE
# aside. Every clause counts here, one that names no git too: a difference
# anywhere means one of the two lost its place in the quotes.
same_clauses() {
  local first
  clause_words "$1"; first="$CLAUSE_WORDS"
  clause_words "$2"
  same_bytes "$first" "$CLAUSE_WORDS"
}
# same_clauses runs as a condition, where the ERR trap does not fire, so each
# failure here is caught by hand.
CLAUSE_WORDS=''
clause_words() {
  local b=$'[ \t]'
  split_clauses "$1" || crashed
  CLAUSE_WORDS=$(trap - ERR; printf '%s\n' "$CLAUSES" \
    | LC_ALL=C sed "s/$SUB_OPEN/ /g; s/$SUB_CLOSE/ /g; s/$b$b*/ /g; s/^ //; s/ \$//") || crashed
}
# A directory with the clauses it was already decided with is passed over: the
# two readings of the directories mostly agree. DECIDED holds those pairs.
DECIDED=()
decide_candidates() {
  local keys texts line key clause found k pair done_pair
  # The payload cwd is always decided, even with no clause of its own: a command
  # that runs git nowhere can still carry a disable literal.
  keys=(''); texts=('')
  while IFS= read -r line; do
    [[ -n "$line" ]] || continue
    IFS="$US" read -r key clause <<<"$line"
    found=''
    for ((k = 0; k < ${#keys[@]}; k++)); do
      [[ "${keys[$k]}" == "$key" ]] && { found="$k"; break; }
    done
    if [[ -n "$found" ]]; then texts[found]+=$'\n'"$clause"
    else keys+=("$key"); texts+=("$clause"); fi
  done <<<"$CANDIDATES"
  for ((k = 0; k < ${#keys[@]}; k++)); do
    pair="${keys[$k]}$US${texts[$k]}"; found=''
    for done_pair in ${DECIDED[@]+"${DECIDED[@]}"}; do
      if same_bytes "$done_pair" "$pair"; then found=1; break; fi
    done
    [[ -z "$found" ]] || continue
    DECIDED[${#DECIDED[@]}]="$pair"
    decide_for_target "${keys[$k]}" "${texts[$k]}"
  done
  # Nothing above refused: a push held by the add-only check (#920) is.
  [[ -z "$PUSH_HELD" ]] || deny "$PUSH_HELD"
  return 0
}
# True when the scans would read what they read for $base_*. cmd_plumb is read
# for `branch` alone.
texts_unchanged() {
  local LC_ALL=C
  [[ "$base_safe" == "$cmd_safe" && "$base_target" == "$cmd_for_target" ]] || return 1
  [[ "$base_plumb" == "$cmd_plumb" ]] && return 0
  case "$cmd_plumb" in *branch*) return 1 ;; esac
  return 0
}
set_base() { base_safe="$cmd_safe"; base_target="$cmd_for_target"; base_plumb="$cmd_plumb"; }
# decide_again <kind> <text> [read] reads the command once more, as reread_text
# rewrites it, unless that gives <text>, or [read], which has been read already.
same_bytes() { local LC_ALL=C; [[ "$1" == "$2" ]]; }
decide_again() {
  reread_text "$1" "$2"
  if same_bytes "$REREAD" "${3:-$2}"; then return 0; fi
  cmd="$REREAD"; cmd_scope="$REREAD"
  drop_backslashes
  strip_texts || crashed
  if texts_unchanged; then return 0; fi
  READING="$1"; PUSH_TEXT=''
  decide_command
}
later_readings() {
  local raw="$1" words_text
  case "$raw" in
    *'#'*) decide_again hash "$raw"; raw="$REREAD"; set_base ;;
  esac
  # All start from the text `hash` left. `empty` is told apart from that, not from
  # `words`: each decides the targets the other leaves out.
  case "$raw" in
    *[\'\"\\\`!]*|*'$('*)
      decide_again words "$raw"
      words_text="$REREAD"
      decide_again redir "$raw" "$words_text"
      if ! same_bytes "$words_text" "$raw"; then decide_again empty "$raw"; fi ;;
  esac
  # Only an option of git's own, a redirection or a `$'...'` divides differently.
  case "$raw" in
    *git*[\'\"\\\`\<\>]*|*git*'$'*|*'$'[\'\"]*git*) decide_again split "$raw" ;;
  esac
  return 0
}

decide_command
set_base
later_readings "$cmd_raw"
# A `#` with one of these beside it may hide lines from every reading above, so
# all of them run again on the text `note` leaves.
case "$cmd_raw" in
  *'#'*$'\\\n'*|*'<<'*'#'*|*'${'*$'\n'*'#'*)
    set_base
    decide_again note "$cmd_raw"
    if ! same_bytes "$REREAD" "$cmd_raw"; then set_base; later_readings "$REREAD"; fi ;;
esac

exit 0
