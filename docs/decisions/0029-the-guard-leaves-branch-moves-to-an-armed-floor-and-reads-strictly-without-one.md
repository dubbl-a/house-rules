---
status: accepted
date: 2026-12-24
---

# The guard leaves branch moves to an armed floor, and reads strictly without one

> Amends [0013](0013-branch-policy-enforced-by-git-hooks-not-command-text.md): its decision, that git's
> hooks are the enforcement, stands. What it says about how `plugins/house/hooks/no-direct-master.sh`
> reads a command is replaced by this record.

## Context and problem statement

ADR 0013 made the git hooks under `.githooks/` (the floor) the enforcement and meant the PreToolUse
hook (the guard) to shrink. It grew to 2,909 lines instead, because it kept working out from the text
which branch and directory a command would land in, in repos where git was about to decide that anyway.
Each fix of that reading opened another hole, in one direction or the other (#934, #940, #941, #945,
#946, #961, #963, #972), and ordinary work was refused for text that only quoted a command. What should
the guard still read, and where?

## Decision drivers

* Git resolves the directory, the branch and the refspec before its hooks run. A text scan never can.
* The threat is an agent's accident. A spelling only someone trying to get past the guard would type gets
  a line below, never code.
* Where no floor stands behind it, the guard is all there is, so a wrong refusal is cheaper than a wrong pass.
* A refusal has to say what to do next.

## Considered options

* **A. Keep patching the reader.**
* **B. The plain-command test:** read a command of listed, simple words precisely and any other as before.
* **C. Drop the reader:** with no floor armed, refuse every commit, push and history command.
* **D. Ask nothing about branches where the floor is armed, and keep one small strict reader for the rest.**

## Decision outcome

Chosen option: "D", because it takes the guess out of the repos that have a floor and keeps the ones that
do not workable.

* **Armed, git decides** every commit, push and history command, one on a protected branch included. In
  every floor state the guard still refuses what git's hooks cannot see: the disable list, the ref-writing
  plumbing, both of these in an alias body, a commit or push aimed at a computed, missing or
  environment-named repository, `git send-pack`, a file or MCP write into the floor, and making a branch in
  the main checkout.
* **What counts as armed** (`floor_is_armed`): `core.hooksPath` names the checkout's `.githooks`, whose
  vendored files are executable, whose folder is exactly what `HEAD` tracks, ignored files included, and whose
  bytes are vouched for by the installed plugin's copy or by a merge. `floor_is_merged` is that second way: the
  same tree on `refs/remotes/origin/HEAD` (else `origin/main`, else `origin/master`). Without it every adopter
  read as unarmed between a plugin update and its sync.
* **The guard arms nothing.** The SessionStart hook arms the session's repo and the house repos under its
  folder. For a clone made or reset later, the guard's refusal names the `arm-git-hooks.sh` command. An
  earlier version of this change ran it on the first branch-moving command. Three reviews each found a
  command that only read another clone and armed it, which switches on that clone's hooks, because the repo
  a command works in was once more a guess from its text.
* **Otherwise a strict reader** (`unarmed_scan`) reads the command once, for a clone whose floor is not
  armed yet, a repo whose hooks another manager owns, whose floor files are edited or not committed yet, or
  whose git is older than 2.28. The checkouts a command may touch are a set, the working directory and every
  path after `cd`, `pushd` and `git -C`, and no clause is matched to one of them. It refuses:
  * a commit, push or history command beside a computed path, `cd -`, `popd` or a bare `cd`
  * a commit or history command when any checkout in the set is on a protected branch, or when the command
    also switches to one by name
  * a push that does not name a remote and a literal refspec, or has a flag other than the common ones that
    take no value
  * a git verb that is computed or not git's own
* **Making a branch uses the same set**, and is refused when it holds the main checkout.
* **The text is prepared once** (`prepare_text`), and errs toward leaving text in.
* **A file path is read as text.** A file tool is refused a path with a `.githooks` or `.git` component, in any
  letter case, directly under the top of an adopted checkout, so a test fixture deeper in the repo stays
  editable. An MCP tool whose name says it writes is refused when any one-line string or object key in its
  input holds such a component. Git's per-user config is refused to both. A floor changed past this check reads
  as not intact at the next branch-moving command.

It refuses some commands it allowed, so it is the breaking class under ADR 0011 and takes the minor (ADR 0012).

### Consequences

* Good, because in an armed repo prose, comments, a `cd` in a subshell and a computed path no longer cause a
  wrong branch refusal.
* Good, because one reading of the text is left, and no later one can disagree with it.
* Bad, because a commit on a protected branch is now refused by git, after the command before it in the same
  call has run, and with git's message instead of the guard's.
* Bad, because `floor_is_merged` trusts a remote-tracking ref, so a forged one vouches for a floor too. The
  guard still refuses the plumbing that writes one.

**One use of the disable list is let through (#1088).** Claude Code's `/doctor prompt-audit` puts
`-c core.hooksPath=/dev/null` on each git command it runs, so without this it ran without git history. `audit_read`
passes a clause that is one `git log`, `git blame`, `git --version` or `git config --file` read in the audit's own
words: its `-c` settings, global options, environment and flags, with only paths, plain revisions and formats free. The
setting ends with that one process, and none of these moves a ref. Any other word, a command inside it or a write
leaves the clause to the disable list, as does the setting in an alias. A new Claude Code version that words its
commands another way is refused again until the list follows it. In a repo with the shipped settings the audit still
runs without history, because the deny rule `Bash(git -c *)` covers those commands after the guard has passed them
(#1102). The owner kept that rule on 2026-12-31: `git -c` can run any command through an alias.

**Accepted false refusals, in every floor state:**

* a comment behind a command, an indented one, or one that holds a quote or a backslash, and any other text
  that names something on the disable list or `send-pack`, as in `git status # not --no-verify`,
  `git grep send-pack` or a pull request title
* a prompt-audit read in a call that also holds a backtick, `&>` or `--output` anywhere, since each can be gone
  from the clause by the time it is read
* from the main checkout, making a branch in the same command as a computed path, as in `cd "$(mktemp -d)" &&
  git init && git checkout -b x`, and writing a script that holds both by heredoc
* an MCP call whose one-line text holds such a path, as in a comment that says `see repo/.githooks/pre-push`:
  word it without the path (a text with a web link in it passes)
* a commit or push with `-C` to a directory that the same command creates, or whose name holds an apostrophe

**And only where the floor is not armed:**

* a branch-moving command beside any computed path, as in `cd "$(git rev-parse --show-toplevel)" && git commit`
* one in a worktree when the command also names a checkout on a protected branch, as in
  `git -C <main> fetch && git rebase origin/main` or `(cd <main> && ls); git commit`, or, with the working
  directory in the main checkout, `git -C <worktree> commit -F <file> && git -C <main> log -1` (#1044): put the
  look at the main checkout in a call of its own, or arm the floor, which allows all of these. Not fixed on
  purpose: telling reads from writes needs a list of verbs, and then exceptions for a backtick and for
  `GIT_DIR`, where a read decides where the commit lands. That is option A again
* one on a branch made earlier in the same command, from a protected branch: make the branch in a separate call
* `git switch main && git merge --ff-only x`
* a push with no refspec, whatever `push.default` says, `git push --tags` included; with a flag that takes a
  value or a cluster such as `-uf`; with `-c` on the same command; with a redirection glued to a word; or
  with a comment behind it
* a refspec with no `:`, a tag or a `HEAD` among them, where `remote.<name>.push` is set or `push.default` is
  `upstream`
* text that reads as a push with no refspec or as an unknown git verb, as in `--title "a git push fix"` or
  `--title "which git hooks run"`: pass the text in a file, or word it another way

**One gap that ordinary commands do reach (#1081).** A write to a hook file whose path is not spelled out beside
the writer passes, in every floor state: through a variable (`f=.githooks/pre-push; cp new $f`), a `for` loop
over the folder, or a `cd` into it. It is recorded and not coded for:

* Joining a variable to its value would still miss the loop, the `cd` and any script, and would refuse reads such
  as `cp $f /tmp/backup`.
* `floor_is_armed` reads the folder itself, so while a changed, added or deleted file is there uncommitted, the
  guard refuses the next commit on a protected branch and push to one, however the write was spelled.
* Until then git runs the changed hook, and a write and a commit in one command both pass.
* Only a sandbox that denies writes to the folder would stop the write itself. That is a setting for the user to
  choose, and it has not been tried here.

**The other gaps that stay, each a spelling no ordinary command has.** In every floor state:

* an empty or blank value of a git option (`git -C "" replace a b`), and a value with a blank or a separator in
  it, except a path with spaces after `-C`, `cd` or `pushd`, which is read
* a redirection glued to the word git or to a ref (`git>log replace a b`)
* an escape inside a `$'...'` string, such as `$'ls\ngit replace a b'`
* a line that starts with `#` and is no comment: one that holds a `$(...)` inside a heredoc the shell expands,
  inside a quoted string, or in a `${...}`
* a comment line that ends in a word with a backslash glued to it, `# C:\dir\`, over `git replace` or `send-pack`
* a word behind `-m` that is no message, as in `bash -c "$(cat s.sh)" -m git push origin main`
* `git checkout --ignore-other-worktrees -B <protected branch>` in a linked worktree, and an abbreviated
  `--git-di=`
* an alias given inline with `-c`, an alias of an alias, a nested shell whose name is computed, and
  `git-send-pack` run by its own path
* a file tool's path that reaches the floor through a symlink, a hard link or a `..` behind a folder that is not
  there; an MCP string of several lines; and a wildcard, as in `rm -rf .githoo*`
* a change to a floor file by a writer the disable list does not name, as in `/bin/rm .githooks/pre-push`,
  `find .githooks -delete` or `echo x >|.githooks/pre-push`; a changed floor file is no longer trusted, so the
  guard then reads the way it does where the floor is not armed
* a redirection or a flag behind a quoted separator (`|`, `;`, `&` or a newline) in a prompt-audit read, as in
  `log --format='%h|%s' > file`, since the split ends the clause there; it writes an ordinary file, and one into
  `.githooks/` is still refused
* a prompt-audit read whose verb is quoted into the value before it, so that git runs the word after it with its
  hooks off, as in `git -c "core.hooksPath=/dev/null log" push origin x`
* setting `core.ignorecase` to false, which turns off the case folding of protected names in the guard and the
  floor, a deliberate act (#982); and `refs/Heads/main`, since only the branch name is folded

Armed: plumbing or `send-pack` behind a computed option value or a redirection, as in
`git -C "$(pwd)" replace a b` or `git >log replace a b`.

Not armed:

* a push that names no ref and redirects to a file with a blank or a parenthesis in its name
* `git checkout -` before a commit; from a feature branch, `git checkout main && git push origin HEAD`; and a
  push from inside a bare repository entered with `cd`
* `env -C <dir> git ...`

What ADR 0013 lists as open for the floor itself, such as a disable and a push in one call, a forged
remote-tracking ref or a second clone, is unchanged. The remote's branch protection is the ceiling for all of it.

### Confirmation

`tests/hooks/run.sh` pins each part of the decision, with a `RESIDUE` row for a gap and an `ACCEPTED FALSE DENY`
row for a false refusal, and runs the arming command a refusal names, then a real `git commit`. `tests/githooks/run.sh`
runs what the armed guard lets through against the floor. `tests/hooks/wall-clock.sh` holds the time and the
number of processes.

## Pros and cons of the options

### A. Keep patching the reader

* Good, because each reported shape gets closed.
* Bad, because every fix so far opened another shape.

### B. The plain-command test

* Good, because it frees the simplest commands of a false refusal.
* Bad, because it adds a second reading that has to agree with the first, and most real commands are not plain.

### C. Drop the reader

* Good, because it is the smallest guard.
* Bad, because a repo with another hook manager could then not commit through an agent at all, and people turn
  off a guard that refuses everything.

### D. The floor decides where it is armed, a strict reader where it is not

* Good, because the hard questions go to git and the reader only has to know what it can read.
* Bad, because an unarmed repo gets more false refusals than before.

## More information

Every command in the old `tests/hooks/run.sh`, and a corpus of ordinary and odd ones, was put through the
released guard and this one, armed and unarmed. 200 that the released guard refused and the armed one leaves to
git were then run for real, each in a fresh clone with the floor armed: none moved a protected branch, there or on
its remote. That comparison missed one shape, a path with a space, found by hand and pinned now.

Prior art, read on 2026-12-24: nothing contradicts the design and nothing simpler covers it. Claude Code's own
docs say a Bash deny rule is no security boundary (https://code.claude.com/docs/en/permissions). git documents
that `--no-verify` skips the commit hooks and the push hook
(https://raw.githubusercontent.com/git/git/master/Documentation/githooks.adoc), which is why the disable list
stays. The `no-commit-to-branch` hook of pre-commit asks git for HEAD and reads no command text
(https://github.com/pre-commit/pre-commit-hooks). Codex makes `.git` read-only inside its writable folders
(https://github.com/openai/codex), a layer a hook cannot add. The docs sites of Codex and Cursor were not reached.
