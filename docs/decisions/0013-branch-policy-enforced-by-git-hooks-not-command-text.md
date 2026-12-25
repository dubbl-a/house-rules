---
status: accepted
date: 2026-09-20
---

# Branch policy enforced by git hooks, not command text

> Amended by [0027](0027-the-floor-reads-the-policy-from-the-ref-it-governs-and-arms-under-any-policy.md) on 2026-12-20: "Policy is read from HEAD" below did not hold for `reference-transaction` and for `pre-push` when the remote's commit is missing, where a weaker policy on HEAD took effect before any PR. Each now reads the policy from the ref it governs, and the floor is armed whatever the branch policy.
>
> Amended by [0029](0029-the-guard-leaves-branch-moves-to-an-armed-floor-and-reads-strictly-without-one.md) on 2026-12-24: the guard asks nothing about branches where the floor is armed, arms one that is only unset, counts a floor that is merged on the remote's default branch as armed, and reads a command once. What this record says about how the guard reads a command, its limits and its false refusals is history; 0029 lists the ones that hold.

## Context and problem statement

PR #57 shipped the current PreToolUse hook after eight review rounds, five each finding a new
bypass class and three confirming the regression fix that followed. Issue #58 records the five
classes those rounds found: the runtime directory, the runtime branch, the runtime config, where
an argument came from, and what is inside a file the command runs. A better parser inside the hook
fixes none of them, because POSIX expands words "immediately before the associated command is
executed, not at the time the command is parsed," and a git alias expands before parsing too, so
the value the hook would need was never in the text to begin with.

## Decision drivers

* A missing dependency or a script crash inside the hook must still fail closed, the posture ADR
  0002 already commits to; a redesign has to keep that instinct rather than trade it for less
  inference.
* git itself resolves the runtime directory, the runtime branch, and the runtime ref on every
  commit and every push, before any hook has to guess at them from a string.
* A GitHub ruleset closes the same gap server-side, but only where the plan allows it, so it
  cannot be the only layer for a fleet with private repos on a free plan.
* Whatever is left for a text scan to do should be a short, literal, enumerable list, not an
  open-ended inference problem that grows a new branch every review round.

## Considered options

* **A. Harden the text scan further.** Patch each bypass class as a review round finds it.
* **B. Give the PreToolUse hook a real shell parser.** Replace the ad hoc quote and clause
  stripping with an actual shell grammar.
* **C. Git hooks as the floor, a GitHub ruleset as the ceiling where the plan allows it, and the
  PreToolUse hook shrunk to the enumerable ways to disable both.**

## Decision outcome

Chosen option: "C: git hooks as the floor, a ruleset as the ceiling, a shrunk hook for the disable
list", because `pre-commit` and `pre-push` already run after git has resolved the real repository,
the real HEAD, and the real ref, so enforcement moves to the place that already knows the runtime
state instead of a hook that has to infer it from text, and the surface left over for the text
scan is short and literal rather than open-ended.

### Consequences

* Good, because `--no-verify` and its abbreviations become one enumerable escape the PreToolUse
  hook refuses outright, rather than one instance of five open-ended inference problems.
* Good, because `core.hooksPath` is machine-local state, so `house doctor` reports whether the
  floor is armed in this checkout instead of the checker inferring it from repo content alone.
* Good, because on git 2.28 and later `--no-verify` skips only `pre-commit` and `pre-push`: the
  `reference-transaction` hook still refuses the ref move, so the escape cannot land a commit on a
  protected branch there at all. That hook honours `carveOuts` the same way `pre-commit` does, or
  a carved-out commit would pass one hook and fail the other. It reads creation from the ref
  itself (`git rev-parse --verify`) rather than from an all-zero old sha, because `update-ref`
  reports zeros whenever the caller states no expected old value.
* Bad, because `reference-transaction` exists only on git 2.28 and later, so a clone on an older
  git has no coverage for the merge, rebase, cherry-pick, and update-ref paths that hook closes.
* Bad, because a linked worktree shares `core.hooksPath` with its main checkout, so arming from
  a worktree with an absolute path would point the whole clone at a directory that vanishes with
  the worktree; arming refuses there and names the command to run in the main checkout.
* Bad, because a foreign hook manager (husky, pre-commit, lefthook) and this floor both want the
  single `core.hooksPath` slot, so arming has to detect and refuse rather than overwrite silently.

The first adversarial round against this shape (2026-09-20, after the first commit) found that
the disable list was itself a text scan guarding the floor's off switch, and that the policy file
was the one thing neither layer protected. Two structural changes answer that, and neither is a
new literal:

* **Policy is read from HEAD.** Every guard reads `HEAD:house.json` (`pre-push` reads the
  remote's own commit where it has one), and the working-tree file counts only in a repo that
  has not committed one yet. A `Write` that flips `branchPolicy` therefore does nothing until it
  lands on the protected branch through a PR, which is the review the policy exists to force.
* **"Armed" means "intact", verified against the plugin's own source.** The PreToolUse hook
  treats a repo as armed only when `core.hooksPath` resolves to the floor (git resolves
  `include.path` for it), every vendored hook file is byte-identical to the plugin's copy and
  executable, and `.githooks/` carries no untracked or modified file. A hook edited by any tool,
  deleted by any spelling, shadowed by an unmanaged `.d` file, or pointed away by a config
  include reads as unarmed on the next call, whatever the command that did it looked like.
  Unarmed, the hook refuses every verb it cannot read as a literal git command and every push it
  cannot read as a literal refspec, and names the arming command.

A second round against those two mechanisms confirmed every round-one shape closed and the
release flow clean, then found the gaps that a structural fix leaves at its edges: `git send-pack`
is a push no git hook sees; `git replace` rewrites what `HEAD:house.json` resolves to unless the
readers pass `--no-replace-objects`; a feature branch that commits `branchPolicy: direct` stood the
whole disable list down because the policy gate ran first; an armed floor on git older than 2.28
was weaker than an unarmed one, since the history scans went quiet for a `reference-transaction`
hook that does not exist there; and an ignored file in `.githooks/` was invisible to `git status`
while the dispatcher ran it anyway. Each is closed the same way: the readers ignore replace refs,
the disable list runs before the policy gate, "armed" requires git 2.28, the integrity test
compares the hooks directory on disk with the tree at HEAD, the dispatchers run only tracked
files, and `send-pack` is read as the push it is. That was the last round by decision: three
rounds, each finding fewer and narrower gaps, is the shape a floor should show, and what follows
is what stays open.

Residue left open by decision, reported rather than chased: a disable and a push in the same
Bash call (the integrity check runs before the call); a git command inside a script whose text
never says `git`; a push from a second clone the session made earlier, whose `HEAD:house.json`
the session controls; and git older than 2.28, where `--no-verify` inside a script skips the
whole floor. The remote ruleset is the ceiling for all four, and `house doctor` names the git
version. Two smaller ones: the ADR 0002 deference files (`.claude/settings.json`, a repo-local
guard hook) are still read from the working tree, so a session can write a Bash-matching
PreToolUse entry and stand this hook down for its later calls in an unarmed repo (an armed one
never defers); and a floor that `house render --apply` has written but nobody has committed reads
as not intact, because the integrity test requires a clean `.githooks/`, so the floor counts once
it is committed, not once it is rendered.

Six more were found after that round and are recorded here as known limits, each with the remote
ruleset as the ceiling; their issues stay open until each is fixed or declined. One is fixed: the strip that feeds target resolution removed a bare message value up to the next
whitespace, so a command glued to it, as in `git status -mx|git commit -m x` or
`git status -m "x"|git commit -m x`, went unseen by the text scan; it now ends the value at an
unquoted `&`, `;`, `|`, `<` or `>`, after a quoted span too. A value holding a `$(`, a backtick,
`<(` or `>(` (or a double-quoted span holding `$(` or a backtick) keeps the whitespace end from
that point, so a `cd` behind a separator inside a nested substitution cannot steer target
resolution; a command glued behind such a value, such as `-m "$(cat msg)";git commit`, is still unseen by the text scan, as before this change (#154). A Bash command long enough to outlast
the guard's 5 second hook timeout was not denied, because Claude Code did not block on a timed-out
hook; the file-tool and MCP scans already deny past `SCAN_BUDGET_MS`, and the Bash scans do not. <!-- docs-drift-ignore: a point-in-time record; ADR 0029 removed that budget -->
Since Claude Code 2.1.295 the guard's `onFailure: "block"` refuses such a command with no
reason, in any repo (ADR 0018); a CLI older than that still runs it (#157). The floor reads
`refs/remotes/*` as proof the remote has a commit, so a forged one, written by
`git fetch origin f:refs/remotes/origin/main`, `git remote set-head`, or a rewrite of
`remote.origin.url`, lets it accept
a local protected branch moved to an unmerged commit (#161). An inline `git -c alias.x='!...'`
body is not read in any state, and an alias that calls another alias is read one level deep (#161).
The CLI removed the floor from inside `house render --apply` (after the github module is disabled)
or `house disable github --apply`, which the text guard does not see; run end to end, it let a
push of an unmerged commit land on the protected branch (#161). That route is now refused: render,
`house enable`, `house disable` and `house uninstall` keep every floor file unless the
remote-tracking default branch's `house.json` (`origin/HEAD`, else `origin/main` or `origin/master`)
sets `modules.github.enabled` to `false`, so the change turning it off lands through a merged pull
request first. Only the remote named `origin` is read, so a clone whose only remote has another
name is not held. A script that deletes the floor files itself remains residue, as does a forged
remote-tracking ref (above).

One more, reproduced with git: with the floor unarmed, the guard reads a pushed branch by the name
typed, so a push naming a local symbolic ref under `refs/heads` that points at a protected branch
is allowed and git moves the protected branch (#875). Armed, `pre-push` sees the resolved
destination.

Setting `core.ignorecase` to false, which turns off the case folding of protected names in the floor
and the guard, is not on the disable list by decision: it is a deliberate act, and the guard exists to
stop accidents (#982). Only the branch name is folded, not the folders before it, so `refs/Heads/main`
is not read as `main` on such a disk; no ordinary command spells it so.

Two more, each reproduced against the hook. The clause split frees the words of a `$(...)` after
`-C`, so the verb behind it is not read as that command's verb: unarmed the guard refuses on one of
the substitution's words, unless that word is a git command, as in
`git -C $(git rev-parse --show-toplevel) commit`, which is allowed; armed, the floor decides.
Reading it needs the split to keep where a substitution ends (#899). And a `-m` message that
spans lines, with the word `git` on the commit's own line, on a commit aimed with `-C <path>`, is
refused as a commit in the payload cwd when that is on a protected branch. That is a false
refusal; a message file passed with `-F`, or a message without that word, avoids it. A later
message line naming `git commit` is refused the same way. Listed, not fixed: stripping across
lines needs quote-aware parsing, where removing too much hides a real command, and the second
reading of the clause, in the later `git`'s directory, carries real refusals, such as a commit
after a subshell or computed `cd` whose `$(git -C <protected checkout> ...)` is the only thing
naming that checkout (#911).

One false refusal is accepted: under `push.default=upstream`, a delete or a `tag <name>` push of a
name whose branch tracks a protected branch is refused, though it moves no branch.
`git push <remote> :<branch>` deletes, and `<tag>:<tag>` pushes a tag. Exempting those words took
parsing that other spellings slipped a branch push past (#899).

One slow shape is left. A clause holding many `git` words was listed once per word and each listing
read them all again: 200 took 19 s, and take 0.3 s since each clause is listed once per directory
(#913). A clause whose `git` words each name a different directory still costs a decision per
directory: 25 take 1.1 s, 50 take 3.7 s and 100 take 15 s on a quiet 4-core machine, so somewhat more
than 50 outlast the guard's timeout, where `onFailure: "block"` is expected to refuse the call as
above. Listed, not fixed: each directory needs its own decision, and no ordinary command has that shape.

A floor that is complete and committed but differs from the installed plugin's copy, as in a clone
whose hooks are newer than the plugin, still reads as unarmed, since nothing vouches for its bytes.
Its refusals say that the copies differ and that git may be enforcing the policy, instead of calling
the floor broken (#913).

Unarmed, a push with an option that takes a value (`-o`, `--repo`, `--receive-pack`, `--exec`,
`--recurse-submodules`) is refused even when it names its branch: the shell can write that value too
many ways to tell its words from a refspec, and each check that tried to read them
let another spelling through (#913, #916). Armed, git reads the option itself.
An option name the shell builds, as by brace expansion, is still not read: listed, not fixed.

Three more pushes are refused unarmed by a separate check, `push_hold`, that runs only on a push every
other scan let through (#920). It refuses a redirection glued to a protected ref, as in `master>log`;
a command that holds a `-c` setting `push.*`, `remote.*` or `branch.*` config, or a `-c` among git's
own options whose key it cannot read, since that config can pick the destination; and a command that
holds a process substitution (`<(...)` or `>(...)`), whose words the guard cannot tell from refspecs.
`--config-env` is on the disable list, so it is refused armed or not. The check can only add a
refusal, and it leaves the text the other scans share alone, since a change there can hide a command
they refuse. The last two classes are looked for anywhere in the command, so harmless pushes are
refused too: one with `-c push.autoSetupRemote=true`, one beside `diff <(...) <(...)` or a quoted
`<(` in the same call, and one after `git switch -c push.x`. Run the push in a separate call, or arm
the floor, where `pre-push` decides instead.

Five more shapes got through because the cleanup that feeds the scans loses text the shell keeps
(#934, #940, #941, #945, #946). Correcting that text in place made earlier versions allow commands
they refuse, so once the first reading has let a command through, `decide_again` runs the same scans
over a corrected copy (`reread_text`). A later reading can only add a refusal.

Two of the five are refused whether the floor is armed or not. A `#` that may be text no longer hides
the rest of its line, from the commit check or from the disable list. Counting quotes to find one goes
wrong on `echo '"' " #1"`, and naming the spellings one by one missed `echo a\ #1`, so the class is
read: a `#` with a quote, a backslash, a `$` or a backtick before it in its line, or with the same quote
character somewhere before and after it. A real comment there is read too. And `git send-pack`, which no
git hook sees, is refused wherever the word follows a `git` in the same clause: behind an empty option
value, in a nested shell, behind a glued redirection, or in an inline alias (`-c alias.x=send-pack`).
Unarmed it used to be read as a push and allowed onto a feature branch. `git grep send-pack` is refused
with it.

The other three are refused only where the floor is not armed: a command in the `-c` string of a
nested shell; a commit or other branch-moving command behind an option whose value is an empty or
blank quoted word, as in `git -C "" commit`; and a push from a protected branch that names no ref and
redirects to a file whose name is not one plain word. Armed, git's hooks see each of them. What the
guard refuses in every floor state, such as `git update-ref` on a protected branch or `git replace`, is
refused behind an empty option value in an armed repo as well: there `git -C ""` reads as `git -C .` for
those commands alone, and a commit or a push behind it is still the floor's.

False refusals this adds: text that only mentions a refused command and stood behind a `#`, such as
the rest of a pull request title, a comment behind a quoted word or a comment in a script written by
heredoc, and, unarmed, text inside a nested shell's string. One that #920 already had and that was not listed here: a commit message that mentions
a bare `-c` after `git`, in the same call as a push, as in
`git commit -m "teach git -c handling" && git push origin feat/p`. Put the text in a file, or run the
push in a separate call.

Still not read, found while closing these and listed, not fixed: a nested shell whose name is computed
or stands behind another program (`$SHELL -c`, `su -c`); a versioned shell name, such as `ksh93` or
`bash-5.2`; a nested shell that reads its options after `< <(...)`, or whose `$'...'` string spells its
blanks as `\x20`; `send-pack` behind a separator that is escaped or inside a `${...}`, as in
`git -C a\;b send-pack`; unarmed, a push that names no ref and redirects to a file such as `"my log"`,
behind a quoted string that holds a `>`, as in `echo "a > b"; git push origin > "my log"`;
and the `git-send-pack` program run by its own path.

The later readings cost time on a very long command that the first one allows. `sh` followed by 3,000
`-o x > l` took 1 to 4 s, and up to twice that unarmed with a quoted redirection target behind it. Both
take under 0.3 s now, as does a script of 1,000 lines with a quoted target on each, since a clause that
names nothing the scans act on is passed over (below).

Two more readings close what still hid a refused command where the floor is armed (#961). `note` ends a
comment at its newline when a backslash stands before it, and reads a `#` as text beside a heredoc the
shell expands, in a line that holds a substitution, and in a command where a `${` is still open at a
newline. `split` divides the words around `git` as the shell does: `git>log replace` is a `git replace`,
a value such as `"a log"` or `"$(pwd)"` after one of git's own options is one word, read as `.`, and the
`$` of a `$'...'` string is no part of it. In an armed repo `split` reads only what is refused in every
floor state, so a commit behind `git -C "$(pwd)"` is still the floor's. A configured alias whose body
names `send-pack` is refused there too.

In a plain command a `cd` inside a subshell now ends with it (#963). It used to count for the rest of
every command, which refused a commit in a worktree after `(cd <main> && git status)` and, unarmed,
allowed one in the main checkout after `(cd <worktree> && ls)`. This is the one correction that can also
take a refusal away. A first version made it for nearly every command and lost correct refusals, since a
directory leaves a subshell in more ways than a text scan can list: through a value, as in
`ROOT="$(cd <main> && pwd)"; git -C "$ROOT" merge`, a function, a here-string or an `eval`. So the test is
now a list of what is allowed, not of what is not, and a command that fails it is read as before.

A command is plain when it holds no `$`, no backtick and no `<<`, `<(` or `>(` anywhere, a message
included; no `eval` and no computed path after `cd`, `pushd` or `-C`; when every parenthesis is paired and
opens where a command starts; and when its clauses are the same in both readings, which a separator, a
`#` or a newline inside quotes breaks, except in a one-line message. Beyond that, each clause starts with
a command from a short list (`git`, `cd`, `ls`, `echo` and a few more that neither run another command
nor move the shell unseen), and a `cd` takes one path and no option and is in no pipeline, not in the
background and not behind a `||`. Those last tests are not made inside a first subshell that holds no
other: up to its end both readings agree, and nothing run there can move the shell around it. That covers
`case`, `if`, functions, `coproc`, `env -C`, `xargs`, `popd`, `source` and aliases without naming one.

False refusals that stay: `out=$(cd <main> && ls); git commit`, `(cd <main> && ls); npm test; git commit`
and a commit message of several lines after such a subshell. What stays let through while the floor is not
armed: `(cd <worktree> && echo "$x"); git commit` on a protected branch. `tests/hooks/run.sh` pins both
kinds. Running the subshell in a separate call avoids either.

False refusals this adds: a comment that mentions a refused command and holds a `$(...)` or a backtick,
in a command with a heredoc the shell expands above it; and, unarmed, text that glues a redirection
to the word git, as in `--body "git>log is odd"`.

Still not read, found while closing these: a `cd` that a `|` or a `&` puts in a subshell, one inside
backticks, and one in a subshell inside a quoted string, as in `bash -c "(cd <dir>); git commit"`, which
all still count for the rest of the command; the line below one that ends in two backslashes, which is
joined to it; armed, an option value whose substitutions nest four deep; and an option value that
`split` reads as `.` is decided in the payload's directory, so a repository that only such a value
names, from outside any adopted one, is not seen.

These readings run on more commands, and a command can be read a dozen times. When each reading put
every clause through every scan, a file of 400 ordinary lines written by heredoc took 5 to 8 s, past the
guard's timeout, where it had taken 2 to 3 s. Two things keep that down, and neither looks at a
command's length. A loop over the clauses passes over one that holds none of the text its scans act on,
which in a source file is nearly all of them; the test in the loop has to stay wider than the scans. And
the scans over the whole command, which do not depend on the directory, run once per checkout in a
reading. The same files take 2 to 3 s again, and ordinary short commands are not slower.
`tests/hooks/wall-clock.sh` holds such a file under its limit.

### Confirmation

`tests/githooks/run.sh` runs real commits and real pushes against a bare remote and fixture repos,
so no text trick can fool it. `tests/hooks/run.sh` pins the PreToolUse hook's disable list, one
case per literal and its innocent neighbor, and the integrity test: an edited, deleted, or
shadowed floor file and a config include that moves `core.hooksPath` each read as unarmed on the
next call, and a tag push, a feature push, and a linked worktree each stay allowed. The `guard` family in `plugins/house/payload/check.mjs`
carries a floor verdict beside the three it already reports: a warning when the vendored hook
files are missing, and a finding when a present file is not executable or not substantive.

## Pros and cons of the options

### A. Harden the text scan further

* Good, because it is the smallest diff from what already exists.
* Bad, because eight rounds already proved this settles nothing: each fix bought a new bypass
  class in a new shape, unbounded by construction, and every added rule also bought new false
  denies on legitimate commands.

### B. Give the PreToolUse hook a real shell parser

* Good, because it would read a command's syntax correctly where the current ad hoc scan sometimes
  does not.
* Bad, because a correct parse of `git up` is still `["git", "up"]`, exactly as blind as a regex,
  since the alias body lives in `.gitconfig`, outside any AST a parser could build. It also boots a
  full interpreter on every Bash call for no runtime value gained.

### C. Git hooks as the floor, a ruleset as the ceiling, a shrunk hook for the disable list

* Good, because it settles all five classes at once: it stops mattering whether the command came
  from a shell, a Makefile, an MCP tool, or another agent, since git resolves the ref no matter
  which one produced it.
* Bad, because it is three moving pieces, a vendored hook, an armed config value, and a plan-gated
  ceiling, instead of one script, so a reader now holds a small system in their head instead of a
  single hook.

## More information

This record does not supersede [0002](0002-hook-fails-open-without-a-manifest.md); ADR 0002's
fail-open posture (no `house.json`, a deferred repo-local hook, a crash) stands unchanged, because
what shrinks here is only the piece of that hook that used to carry the entire branch-policy
decision by itself. It supersedes nothing else.

Receipts: #58, where the five classes and the eight review rounds are recorded; #34, the seams a
hardened text scan tried and failed to close; #1, the reverted fix that first showed a patched
bypass creates a new one; #57, which shipped the PreToolUse hook this record shrinks; #66,
which lands the floor, the arming, the checker verdict, and this record together.
