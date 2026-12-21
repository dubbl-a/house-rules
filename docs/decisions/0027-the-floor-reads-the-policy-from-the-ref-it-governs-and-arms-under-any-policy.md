---
status: accepted
date: 2026-12-20
---

# The floor reads the policy from the ref it governs, and arms under any policy

> Amends [0013](0013-branch-policy-enforced-by-git-hooks-not-command-text.md) and
> [0017](0017-the-guard-stands-down-when-the-github-module-is-off.md): the claims below that a
> weaker policy "does nothing until it lands on the protected branch" did not hold for the floor's
> `reference-transaction` and `pre-push` hooks. Both records keep their text.

## Context and problem statement

An independent review ran the real git-hook dispatchers in a scratch clone and confirmed three
defects. First, `reference-transaction.d/10-house-branch` read `branchPolicy` from HEAD
(`house_manifest_read "$top"`), not from the branch being moved, so from a feature branch whose
HEAD commits `branchPolicy: "direct"`, or drops `house.json`, a `prepared` transaction moving
`refs/heads/main` onto an unmerged commit was allowed; from `main` the same payload was refused.
Second, `pre-push.d/10-house-branch` fell back to HEAD when the remote's commit was not in this
clone, so with HEAD on such a branch a push of `main` over a remote commit the clone lacks was
allowed; with HEAD on `main` it was refused ("the remote's commit ... is not in this clone").
ADR 0013 ("A `Write` that flips `branchPolicy` therefore does nothing until it lands on the
protected branch through a PR") and ADR 0017 ("the floor's `pre-push` still reads the target
branch's own `house.json` when the session pushes") claimed neither could happen. Third,
`scripts/house/arm-git-hooks.sh` armed only a repo whose working-tree `house.json` said `"pr"`, so
under `"direct"` no dispatcher ran, including the two secrets scaffolds render writes into the same
`pre-commit.d` directory (`20-secrets`, `25-secret-content`). No doc said the secrets backstop goes
dark under `"direct"`, and `--floor-status` there advised `house render --apply`, which could not
arm it.

## Decision drivers

* The policy that governs a branch has to be one a session cannot change without that branch
  moving, or the floor is a policy a feature branch can rewrite.
* No hook may fetch: the floor runs offline, in a shallow clone, and on every commit.
* ADR 0002's posture stands: no manifest anywhere fails open, an unreadable one fails closed.
* No existing refusal may weaken, including the one a worktree add gets under a `PATH` with no
  JSON reader.
* Arming and the hooks must read the same manifest, or one says "applies" while the other does
  not.

## Considered options

* **A. Keep HEAD as the source, and document the gap as residue.**
* **B. Read each protected ref's policy from that ref; with the remote's commit missing, read the
  remote-tracking ref, else a strict default; arm whenever the floor is rendered and the github
  module is on.**
* **C. Fetch the remote's commit in `pre-push` before deciding.**

## Decision outcome

Chosen option: "B", because it closes all three defects with local reads only, and each fallback
can only be as strict as failing open or stricter.

* **`reference-transaction`** reads, for each `refs/heads/*` line that moves a branch, the
  `house.json` at that ref's current commit, and decides policy, `protectedBranches` and
  `carveOuts` from it. A ref being created has no commit of its own and moves nothing, so it is
  allowed before any read, as before. HEAD's reading (HEAD, then the working tree) is taken once up
  front: one that exists and cannot be read (bad JSON, no `jq` or `node`) refuses every branch
  move, which keeps the fail-closed refusal of a worktree add with no JSON reader. Where the moved
  ref's commit has no `house.json` (that branch never adopted house), HEAD's reading decides, as at
  58ab581, and with no manifest anywhere the hook fails open (ADR 0002). Where that commit has a
  `house.json` that cannot be read, the strict default decides (`house_manifest_strict`, shared
  with `pre-push`), never HEAD's policy, since the committer controls HEAD: an unprotected branch
  still moves, and a protected one cannot be loosened by a `"direct"` committed on HEAD. HEAD's
  `protectedBranches` are added to the moved ref's own, so a long-lived branch whose tip predates
  the commit that protected it stays protected; HEAD can add names, never change the policy. The cost
  stays linear in the transaction, since pack-refs and gc hand the hook every branch with no old
  value stated: one `git for-each-ref` joined against the transaction in one `awk` pass gives each
  line its current value, lines that move nothing drop out with no git call, one
  `git cat-file --batch-check` names every remaining ref's manifest blob, and a blob is parsed once
  however many refs share it (`use_head_reading`, `read_blob`).
* **`pre-push`** keeps its fast path: a remote commit the clone has is read with HEAD as the
  fallback when it has no `house.json`. When the clone lacks that commit, the policy comes from
  `refs/remotes/<remote>/<branch>` read on its own, and when that ref is missing or has no
  `house.json`, from `house_manifest_strict`: `"pr"`, no carve-outs, and `master` and `main` plus
  every name HEAD's `protectedBranches` lists (the working tree's when HEAD has none). HEAD can only
  add names there, never loosen the policy. A push that names a URL has no such ref, so it gets the
  default. The refusal message is unchanged.
* **Arming** (`arm-git-hooks.sh`) reads `house.json` as the hooks do, `HEAD:house.json` with the
  working tree only when HEAD has none, and arms when it is a readable object and the github module
  is on, whatever `branchPolicy` says. A session started above several clones picks each child repo
  by the same read, so a manifest committed but deleted from the working tree still counts. Under
  `"direct"` every `10-house-branch` guard stands down by itself, as it always has, and the secrets
  hooks run. Every reader follows: the probe adds `branchPolicy` and `githubOff`; `house doctor`
  takes the github switch from the probe, so its floor line and arming read the same commit, keeps
  `effective branch guard: NONE (branchPolicy direct)`, and adds a floor line saying the branch
  guard stands down while the rest of the floor runs; render's `AGENTS.md` block names
  `--floor-status` wherever it vendors the floor; and the checker's guard family holds a
  `"direct"` repo's floor to the same integrity checks, warning when it is absent.

What changes for a `"pr"` repo, whose protected branch commits `"pr"`: its hooks were already armed,
so only branch moves and pushes decided from a checked-out branch whose `house.json` differs from
the protected branch's change. From a branch that is weaker (`"direct"`, no `house.json`, a name
dropped), `reference-transaction` now refuses moving the protected branch onto a commit no remote
has, and `pre-push` refuses a push over a remote commit the clone lacks. From a branch that lists
more `protectedBranches`, both hooks still protect those names, as before. What changes for a repo on `"direct"` with the github module on: it is now armed, so its
`20-secrets` and `25-secret-content` scaffolds refuse what they match, and its branch guard needs
`jq` or `node` on git's `PATH` like a `"pr"` repo's. Class under ADR 0011: tightening what the
branch guard denies is the breaking class, so below 1.0 this takes the minor (ADR 0012).

### Consequences

* Good, because a policy change takes effect when it is on the protected branch, which is what ADR
  0013 promised: a fast-forward that lands `"direct"` on `main` through a PR lets the next local
  commit on `main` through, and nothing committed on another branch does.
* Good, because the secrets backstop runs in every adopted repo with the github module on, and
  `--floor-status` advice to run `house render --apply` now arms what it names.
* Bad, because a remote-tracking ref is now a second source of policy for `pre-push`, so ADR 0013's
  forged-ref residue reaches it too: a clone that writes `refs/remotes/origin/main` by hand can make
  the stand-in say `"direct"`. The PreToolUse hook's disable list refuses that write, and the
  remote's branch protection is the ceiling, as for `reference-transaction`.
* Bad, because the strict default learns a protected name beyond `master` and `main` only from
  HEAD or the working tree, so a name the remote's branch protects and no local manifest lists gets
  no refusal there.
* Bad, because a `"direct"` repo now meets the floor's fail-closed reads: a `house.json` that does
  not parse, or a `PATH` with neither `jq` nor `node`, refuses its commits where before nothing ran.
* Bad, because `reference-transaction` now parses one more manifest for each distinct `house.json`
  among the moved branches' commits that differs from HEAD's, one `jq` or `node` run per blob.

Residue: a remote-tracking ref is only as current as the last fetch. When the remote's commit is
missing and `refs/remotes/<remote>/<branch>` still points at a commit whose `house.json` says
`"direct"`, `pre-push` decides from that, even after the remote has moved to `"pr"`. Only a fetch
could know better, and no hook fetches; the remote's branch protection covers it.

Residue restated, unchanged by this record: the floor still reads `refs/remotes/*` as proof the
remote has a commit, so a forged remote-tracking ref lets it accept a local protected branch moved
to an unmerged commit (ADR 0013, #161); and the `pre-commit` dispatcher runs a `.d` hook that is
staged in the index, by design (`tests/githooks/run.sh` case c07b; handbook `github.md`, "Adding
your own hook").

### Confirmation

`tests/githooks/run.sh` runs each defect as a real-git case that failed on the hooks at 58ab581 and
passes now: c33 and c34 (`reference-transaction` from a HEAD that commits `"direct"`, and from one
with no `house.json`), c35 and c36 (`pre-push` over a remote commit the clone lacks, with and
without a remote-tracking ref), c42 (a `"direct"` repo arms, `20-secrets` refuses a staged `.env`,
and a commit on `master` passes) and c43 (an uncommitted `"direct"` in a fresh clone still arms,
and the committed `"pr"` still refuses). c37 and c38 are the positive controls (a `"direct"` policy
merged through a PR governs both hooks), and c39 to c41 keep a fresh, a shallow and an offline
clone green. c24, the working-tree edit, is unchanged. Cases that failed on the first version of
this change and pass now: c44 and c45 (the strict default refuses a force push over, and a delete
of, a `release` that HEAD's `protectedBranches` lists, through a URL and through a remote never
fetched), c46 (an unprotected branch whose own `house.json` is unreadable moves from a readable
HEAD; from an unreadable HEAD every move is still refused), c49 (a `release` only HEAD's
`protectedBranches` lists cannot move onto an unmerged commit, and a `"direct"` HEAD does not
loosen a branch whose own commit says `"pr"`), c50 (with its own `house.json` unreadable, a
protected branch cannot be moved from a `"direct"` HEAD, nor a branch only HEAD protects),
c47 (a child repo whose `house.json`
is committed but deleted from the working tree is armed), and c48 (a pack-refs-shaped and a
move-shaped transaction of 400 branches cost a small multiple of 100, a ratio of CPU time so the
check holds on any machine). `tests/check/guard.test.mjs` and `tests/cli-house.test.mjs` pin the
checker, render and doctor readings, including doctor and arming agreeing on the github switch
when HEAD and the working tree differ.

## Pros and cons of the options

### A. Keep HEAD as the source, and document the gap as residue

* Good, because it changes nothing an adopter runs.
* Bad, because the gap is reachable by committing one file on a feature branch, which is the move
  ADR 0013's structural fix existed to close.

### B. Read the governed ref, then the remote-tracking ref, then a strict default

* Good, because every read is local, and each fallback is the stricter answer.
* Bad, because the remote-tracking ref is only as current as the last fetch, and only as honest as
  the clone that wrote it.

### C. Fetch in `pre-push`

* Good, because it would read the commit the remote really runs.
* Bad, because a hook that touches the network fails offline, slows every push, and can be pointed
  at a remote that answers whatever it likes.

## More information

Receipts: the reviewer's reproductions in a scratch clone at 58ab581, re-run as the cases above;
ADR 0013's "Policy is read from HEAD" paragraph and ADR 0017's consequences, which this record
corrects; ADR 0002 for the missing-manifest posture; ADR 0011 and ADR 0012 for the release class.
