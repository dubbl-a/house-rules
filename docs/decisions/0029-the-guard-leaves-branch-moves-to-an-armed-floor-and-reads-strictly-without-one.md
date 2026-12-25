---
status: accepted
date: 2026-12-24
---

# The guard leaves branch moves to an armed floor, and reads strictly without one

> Amends [0013](0013-branch-policy-enforced-by-git-hooks-not-command-text.md): what that record says
> about how `plugins/house/hooks/no-direct-master.sh` reads a command, from "Residue left open by
> decision" to its Confirmation, is replaced by this one. Its decision, that git's hooks are the
> enforcement, stands, and this record takes it further.

## Context and problem statement

ADR 0013 made the git hooks under `.githooks/` (the floor) the enforcement and meant the PreToolUse
hook (the guard) to shrink. It grew instead, to 2,909 lines, because it kept working out from the text
which branch and which directory a command would land in, in repos where git was about to decide that
anyway. Each fix of that reading opened another hole, in both directions (#934, #940, #941, #945, #946,
#961, #963, #972), and the last one read a command up to a dozen times. Ordinary work was refused for
text that only quoted a command. What should the guard still read, and where?

## Decision drivers

* Git resolves the directory, the branch and the refspec before its hooks run. A text scan never can.
* The threat is an agent's accident. A spelling only someone trying to get past the guard would type is
  out of scope: it gets a line below, never code.
* Where no floor stands behind it, the guard is all there is, so there a wrong refusal is cheaper than a
  wrong pass.
* A refusal has to say what to do next.

## Considered options

* **A. Keep patching the reader.**
* **B. The plain-command test:** read a command of listed, simple words precisely and any other as before.
* **C. Drop the reader:** with no floor armed, refuse every commit, push and history command.
* **D. Ask nothing about branches where the floor is armed, arm it where that is safe, and keep one small
  strict reader for the rest.**

## Decision outcome

Chosen option: "D", because it takes the guess out of the repos that have a floor and keeps the ones that
do not workable.

* **Armed, git decides.** A commit, push or history command gets no branch question, a `git commit` on a
  protected branch included. What still runs in every state is what git's hooks cannot see: the disable
  list, the ref-writing plumbing, alias bodies, a commit or push aimed at a computed, missing or
  environment-named repository, `git send-pack`, the file and MCP checks, and the rule against making a
  branch in the main checkout.
* **A merged floor counts as armed.** `floor_is_armed` asked for the installed plugin's own bytes, so every
  adopter read as unarmed between a plugin update and its sync. A floor whose `HEAD:.githooks` is the same
  tree as on `refs/remotes/origin/HEAD` (else `origin/main`, else `origin/master`) now counts too
  (`floor_is_merged`): a merged pull request vouched for it. The other integrity tests stay, asked in one `git
  status` that lists untracked and ignored files too: an edited, deleted, planted or symlinked file under
  `.githooks` is not armed, and neither is one git cannot answer for.
* **An unset floor is armed on the spot.** Where `core.hooksPath` is unset or names a `.githooks` folder that
  is gone, and the command holds a commit, push or history verb, the guard runs the `arm-git-hooks.sh` beside
  it for the main checkout and reads the floor once more. Only for the checkout the command starts in: a clone
  that the command names beside it keeps its hooks off. That script refuses to overwrite another tool's hooks,
  and gives the vendored files back a lost execute bit.
* **Otherwise a strict reader** (`unarmed_scan`), for a repo whose hooks another manager owns, whose floor
  files are edited or not committed yet, or whose git is older than 2.28. It reads the command once.
  * The checkouts a command may touch are a set: the working directory and every path after `cd`, `pushd`
    and `git -C`. No clause is matched to a directory. A computed path, `cd -`, `popd` or a bare `cd`
    beside a branch-moving command is refused. The working directory leaves the set only behind a leading
    `cd <existing directory>` or when every git command has a literal `-C`.
  * A commit or history command is refused when any checkout in the set is on a protected branch, or when
    the command also switches to one by name.
  * A push must name a remote and a literal refspec, with common flags that take no value.
  * A git verb that is computed or not git's own is refused.
* **The branch rule uses the same set.** Making a branch is refused when the set holds the main checkout.
* **The text is prepared once** (`prepare_text`), and errs toward leaving text in.
* **A file path is read as text.** A file tool is refused a path with a `.githooks` or `.git` component, in any
  letter case, when the folder before it is the top of an adopted checkout, so a test fixture deeper in the
  repo stays editable. An MCP tool whose name says it writes is refused when any one-line string or object key
  in its input holds such a component, and git's per-user config is refused to both. No symlink is followed and
  no `..` resolved: a floor changed that way reads as not intact at the next branch-moving command.

It is the breaking class under ADR 0011, since it refuses some commands it allowed, so below 1.0 it takes
the minor (ADR 0012).

### Consequences

* Good, because in an armed repo prose, comments, a `cd` in a subshell and a computed path no longer cause a
  wrong branch refusal.
* Good, because one reading of the text is left, and no later one can disagree with it.
* Bad, because a commit on a protected branch is now refused by git, after the command before it in the same
  call has run, and with git's message instead of the guard's.
* Bad, because the guard now writes one git setting, `core.hooksPath`, in the clone a command starts in.
* Bad, because `floor_is_merged` trusts a remote-tracking ref, so a forged one (ADR 0013) vouches for a
  floor too. The guard still refuses the plumbing that writes one.

**No longer refused, armed, since git's hooks decide it:** a commit on a protected branch, in every spelling,
and a commit beside a computed directory.

**False refusals that stay or are new, in every floor state:**

* a comment after a command, or an indented one, that names something on the disable list or `send-pack`, as
  in `git status # not --no-verify`; also a comment line that holds a quote or a backslash
* other text that names one, such as `git grep send-pack`, or a pull request title
* from the main checkout, making a branch in the same command as a computed path, as in `cd "$(mktemp -d)" &&
  git init && git checkout -b x`, and writing a script that holds both by heredoc
* an MCP call whose one-line text holds such a path, as in a comment that says `see repo/.githooks/pre-push`:
  word it without the path (a text with a web link in it passes)
* a commit or push with `-C` to a directory that the same command creates, or whose name holds an apostrophe

**And only where the floor is not armed:**

* a commit, push or history command beside any computed path, as in `cd "$(git rev-parse --show-toplevel)" &&
  git commit`, or beside `cd -`
* one in a worktree when the command also names a checkout on a protected branch, as in
  `git -C <main> fetch && git rebase origin/main` or `(cd <main> && ls); git commit`
* one on a branch made earlier in the same command, from a protected branch: make the branch in a separate
  call
* `git switch main && git merge --ff-only x`
* a push with no refspec, whatever `push.default` says, `git push --tags` included; with a flag that takes a
  value or a cluster such as `-uf`; with `-c` on the same command; with a redirection glued to a word; or
  with a comment behind it
* a refspec with no `:`, a tag or a `HEAD` among them, where `remote.<name>.push` is set or `push.default` is
  `upstream`
* text that reads as a push with no refspec or as an unknown git verb, as in `--title "a git push fix"` or
  `--title "which git hooks run"`: pass the text in a file, or word it another way

**Gaps that stay, each a spelling no ordinary command has:**

* an empty or blank value of a git option (`git -C "" replace a b`), and a value with a blank or a separator in
  it, except a path with spaces after `-C`, `cd` or `pushd`, which is read
* armed, plumbing or `send-pack` behind a computed option value or a redirection, as in
  `git -C "$(pwd)" replace a b` or `git >log replace a b`
* a redirection glued to the word git or to a ref (`git>log replace a b`)
* an escape inside a `$'...'` string, such as `$'ls\ngit replace a b'`
* a line that starts with `#` and is no comment: one that holds a `$(...)` inside a heredoc the shell expands,
  inside a quoted string, or in a `${...}`
* a word behind `-m` that is no message, as in `bash -c "$(cat s.sh)" -m git push origin main`
* unarmed, a push that names no ref and redirects to a file with a blank or a parenthesis in its name
* `git checkout -` before a commit; from a feature branch, `git checkout main && git push origin HEAD`; and a
  push from inside a bare repository entered with `cd`
* `git checkout --ignore-other-worktrees -B <protected branch>` in a linked worktree, and an abbreviated
  `--git-di=`
* a comment line that ends in a word with a backslash glued to it, `# C:\dir\`, over `git replace` or `send-pack`
* `env -C <dir> git ...` where the floor is not armed, and an alias given inline with `-c`
* a nested shell whose name is computed, `git-send-pack` run by its own path, and an alias of an alias
* a file tool's path that reaches the floor through a symlink, a hard link or a `..` behind a folder that is not
  there; an MCP string of several lines; and a wildcard, as in `rm -rf .githoo*`

What ADR 0013 lists as open for the floor itself, such as a disable and a push in one call, a forged
remote-tracking ref or a second clone, is unchanged. The remote's branch protection is the ceiling for all of it.

### Confirmation

`tests/hooks/run.sh` pins each part of the decision, with a `RESIDUE` row for a gap and an `ACCEPTED FALSE DENY`
row for a false refusal, and runs a real `git commit` in a repo the guard has just armed. `tests/githooks/run.sh`
runs what the armed guard now lets through against the floor, a commit on a protected branch first.
`tests/hooks/wall-clock.sh` holds the time and the number of processes.

## Pros and cons of the options

### A. Keep patching the reader

* Good, because each reported shape gets closed.
* Bad, because every fix so far opened another shape, in one direction or the other.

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
its remote. That comparison missed one shape, a path with a space, which was found by hand and is pinned now.

Prior art, read on 2026-12-24: nothing contradicts the design and nothing simpler covers it.
Claude Code's own docs say a Bash deny rule is no security boundary and that a rule for `git push` misses
`git -C . push` (https://code.claude.com/docs/en/permissions). git documents that `--no-verify` skips the
commit hooks and the push hook (https://raw.githubusercontent.com/git/git/master/Documentation/githooks.adoc),
which is why the disable list stays.
The `no-commit-to-branch` hook of pre-commit asks git for HEAD and reads no command text
(https://github.com/pre-commit/pre-commit-hooks), the choice made here for an armed floor. Codex makes `.git`
read-only inside its writable folders (https://github.com/openai/codex), a layer a hook cannot add. The docs
sites of Codex and Cursor were not reached.
