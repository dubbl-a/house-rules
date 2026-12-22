---
status: accepted
date: 2026-12-20
---

# The floor reads the policy from the ref it governs, and arms under any policy

> Amends [0013](0013-branch-policy-enforced-by-git-hooks-not-command-text.md) and
> [0017](0017-the-guard-stands-down-when-the-github-module-is-off.md): the claims below that a
> weaker policy "does nothing until it lands on the protected branch" did not hold for the floor's
> `reference-transaction` and `pre-push` hooks. Both records keep their text.

> Note, 2026-12-21 (#904): three answers changed after this record. A HEAD `house.json` that cannot
> be read arms the floor, without the working tree standing in for it, and arming says nothing where
> `.githooks` is not checked out. A tree that cannot be read makes `house.json` unread, not missing,
> so where the floor is armed an offline treeless clone of a repo that never adopted house is refused
> too, since absence cannot be known there. A failed `awk` or `git for-each-ref` while
> `reference-transaction` reads the branch moves refuses the transaction, except in a repo with no
> commit yet, or with no `house.json` in HEAD, the working tree or a branch the transaction names.
> Two kinds of environment setting made `house.json` read as missing (#913, #916). The branch hooks and
> arming now unset `GIT_NO_LAZY_FETCH`, under which git reports an unfetched tree as holding no such
> path, and the hooks make a relative `GIT_DIR`, `GIT_COMMON_DIR` or object directory absolute,
> which named nothing when read from a work tree elsewhere. Relative alternate object directories set
> in the environment are not handled: listed, not fixed.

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

Chosen option: "B", because it closes all three defects with local reads only, and the few cells
it decides more loosely than 58ab581 are named below, each with its reason.

* **One rule, in one place.** Both branch guards call the same three functions in
  `house-lib.sh`, so no path of either hook can drift from the rule: `house_head_read`,
  `house_source_read` and `house_policy_decide`. For a branch being moved or pushed there is a
  trusted source, the commit that already governs that branch, and there is HEAD, which the
  committer controls:
  1. HEAD's `house.json` (the working tree's when HEAD has none) is read once per hook run. One
     that exists and cannot be read (bad JSON, no `jq` or `node`) refuses, as at 58ab581.
  2. The policy, names and carve-outs come from the trusted source: its own when its `house.json`
     reads; HEAD's reading, carve-outs included, when the source is the real commit and has no
     `house.json` at all (a branch that never adopted house; with none anywhere the hook fails
     open, ADR 0002); the strict default (`house_manifest_strict`: `"pr"`, `master` and `main`, no
     carve-outs) when its `house.json` cannot be read, when a remote-tracking ref stands in and
     its commit has none, or when there is no trusted source. Carve-outs follow the policy because
     they are part of what landed on the protected branch through a PR.
  3. HEAD's `protectedBranches` are always added. HEAD never sets the policy or the carve-outs,
     except through the missing-manifest path of step 2. A long-lived branch whose tip predates
     the commit that protected it therefore stays protected.

  The hook refuses when the policy is `"pr"` and the branch is in the names, subject to its
  existing allow conditions, which do not change: a commit a remote already has, a change
  confined to the carve-outs, a creation, and the fast paths.
* **`reference-transaction`**'s trusted source is the moved ref's current commit. A ref being
  created has no commit of its own and moves nothing, so it is allowed before any read, as before.
  The cost stays linear in the transaction, since pack-refs and gc hand the hook every branch with
  no old value stated: one `git for-each-ref` joined against the transaction in one `awk` pass
  gives each line its current value, lines that move nothing drop out with no git call, one
  `git cat-file --batch-check` names every remaining ref's manifest blob, and the lines are decided
  in blob order (one `sort`), so each distinct blob is parsed once per hook run however the
  transaction orders them. A line left undecided (a missing or failing `sort`) refuses the move.
* **`pre-push`**'s trusted source is the remote's commit when this clone has it, else
  `refs/remotes/<remote>/<branch>` read by that exact full name when `<remote>` is a remote this
  clone has configured, else none. A push that names a URL or a path has no stand-in, so with the
  remote's commit missing it gets the strict default. "Configured" means listed by `git remote`,
  which does not list a legacy `.git/remotes/<name>` file, so such a remote has no stand-in either
  (the stricter answer). The refusal message is unchanged.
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

What the rule decides, by the trusted source's state and HEAD's, and how each cell compares with
58ab581, which read HEAD alone in `reference-transaction`, and in `pre-push` read the remote's
commit when the clone had it (HEAD where that commit had no `house.json`, and an unreadable one
refused the push) and HEAD alone otherwise. "Source" and "HEAD" are each one's
`protectedBranches`; "stricter" means it refuses everything 58ab581 refused, and more; the
classes (a), (b) and (c) are the only cells looser than 58ab581, and are listed below.

| Trusted source | HEAD `pr` | HEAD `direct` | HEAD has none | HEAD unreadable |
|---|---|---|---|---|
| `pr` | `pr`, source + HEAD, source's carve-outs; stricter or equal, but (c) | `pr`, source + HEAD, source's carve-outs; stricter | `pr`, source, source's carve-outs; stricter, equal on `pre-push`'s remote-commit path | refuse; equal, stricter on the remote-commit path |
| `direct` | `direct`; (a) | `direct`; equal | `direct`; equal | refuse; equal, stricter on the remote-commit path |
| no `house.json`, real commit | HEAD's reading; equal | HEAD's reading; equal | fail open; equal | refuse; equal |
| no `house.json`, tracking ref | `pr`, `master`, `main` + HEAD; stricter or equal | the same; stricter | `pr`, `master`, `main`; stricter | refuse; equal |
| unreadable | `pr`, `master`, `main` + HEAD; stricter or equal, but (b) | the same; stricter, but (b) | `pr`, `master`, `main`; stricter, but (b) | refuse; equal |
| none (`pre-push`) | `pr`, `master`, `main` + HEAD; stricter or equal | the same; stricter | `pr`, `master`, `main`; stricter | refuse; equal |

The three looser classes:

* **(a)** The trusted source's own `house.json` says `"direct"` while HEAD says `"pr"`: allowed
  where 58ab581 read HEAD (`reference-transaction`, and `pre-push` without the remote's commit),
  by design, since that policy landed on the branch through a PR (c37, c38).
* **(b)** On `pre-push`'s remote-commit path, the remote's commit is in the clone and its
  `house.json` cannot be read: 58ab581 refused the whole push, and the rule applies the strict
  default, so a push of a branch outside `master`, `main` and HEAD's names goes through. A branch
  that unreadable manifest itself protected is then covered only by the remote's branch
  protection.
* **(c)** In `reference-transaction`, the carve-outs come from the moved branch's own commit, not
  HEAD's: a protected branch moved onto a commit that changes only what its own `house.json`
  carves out is allowed although HEAD carves out nothing, where 58ab581 refused. The reverse also
  holds: HEAD's carve-outs no longer open a branch whose own `house.json` lacks them (stricter).
  `pre-push` already used the remote's carve-outs on the remote-commit path.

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
* Bad, because `reference-transaction` now parses each distinct `house.json` among the moved
  branches' commits that differs from HEAD's, one `jq` or `node` run each.
* Bad, because a protected branch's own carve-outs now open a local move HEAD's would not, class
  (c) above.
* Bad, because a `house.json` that cannot be read on the remote's commit no longer refuses the
  whole push (see the table), so a branch only that manifest protected relies on the remote.

Residue: a remote-tracking ref is only as current as the last fetch. When the remote's commit is
missing and `refs/remotes/<remote>/<branch>` still points at a commit whose `house.json` says
`"direct"`, `pre-push` decides from that, even after the remote has moved to `"pr"`. Only a fetch
could know better, and no hook fetches; the remote's branch protection covers it.

Partial clones, probed for #888 with real `--filter=blob:none` and `--filter=tree:0` clones of a
local remote. Online, git fetches a `house.json` on demand when a hook reads it, and every answer
matches a full clone's. Offline, a blob or tree that was never fetched cannot be read, though the
commit naming it is there. The hooks took that for a branch with no
`house.json` and gave HEAD's reading, so a `"direct"` HEAD could move `master` or push over it, and a
HEAD whose own blob was missing read as not adopted; and because `git cat-file --batch-check` dies on
the first such object, every later line of the same transaction lost its manifest too. Now such a
manifest is unreadable: the strict default for a governed branch, a refusal at HEAD (c58). The hook
leaves git's lazy fetching on for the reads that follow a failed one, because with it off git reports
an unfetched tree as a path that is not there; the cost is a failed fetch or two per moved commit,
offline only. Residue: the strict default knows no name that only the unread manifest protects, so
offline a `release` listed nowhere else can still be moved or pushed, where a full clone refuses. The
remote's branch protection covers it.

Residue: deleting a protected branch and creating it again at another commit passes
`reference-transaction`, as it did before this record. A deletion and a creation are each allowed
before any policy is read, since a ref that does not exist has no commit to carry one, and the hook
keeps no memory between transactions. Probed: `git branch -D master` then `git branch master <unmerged
commit>` both pass, where moving `master` there in one step is refused. `pre-push` compares with the
remote and still refuses the push, so what this reaches is the local branch only, like the forged
tracking ref below.

Residue: a remote-tracking ref that is a symref is read as the ref it points at. Probed: pointed at a
local branch, it is a forged tracking ref by another spelling, and both hooks take that branch's
commit as the remote's; pointed at another tracking ref, it gives that ref's policy; dangling, it
stands in for nothing, and the strict default decides. Git writes none for a branch by itself (only
`refs/remotes/<remote>/HEAD`), and the PreToolUse hook's disable list refuses the `git symbolic-ref`
that would.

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
protected branch cannot be moved from a `"direct"` HEAD, nor a branch only HEAD protects), c51
(with a remote-tracking ref standing in for a remote commit the clone lacks, a force push over and
a delete of a branch only HEAD protects are refused), c52 (a remote-tracking ref with no
`house.json` gets the strict default, not a `"direct"` HEAD), c53 (a local branch named
`refs/remotes/origin/main` does not stand in for a tracking ref, and a push to a URL with a colon
has no stand-in), c54 (a leftover tracking ref for a name that is not a configured remote does not
stand in), c55 (one transaction moving two branches decides each by its own manifest, in either
order), c56 (a failing `sort` refuses the move), c47 (a child repo whose `house.json` is committed
but deleted from the working tree is armed), and c48 (pack-refs-shaped, move-shaped, mixed-manifest and
fetch-shaped transactions cost in proportion to their lines once the start-up cost is taken off, and
branches alternating between two manifests cost a small multiple of one shared manifest: ratios of
CPU time, so the check holds on any machine). Added for #888: c57 (refusals print in the
transaction's order) and c58 (the offline blobless and treeless clones above).
`tests/githooks/matrix.sh` drives both real dispatchers across the table above: every HEAD state,
every trusted-source state, each with and without a `docs/*` carve-out where it has a policy, a
branch named by HEAD only, the source only, both, neither, or `master`, for a move, a docs-only
move, a delete and a create, checked against the table restated in the test rather than the
hooks' code. In its remote-commit cells the tracking ref says the opposite of the remote's commit.
It fails when the shared function stops adding HEAD's names, when `pre-push` skips the
remote-commit path for the tracking ref, and when a tracking ref with no `house.json` gets HEAD's
reading. `tests/check/guard.test.mjs` and `tests/cli-house.test.mjs` pin the
checker, render and doctor readings, including doctor and arming agreeing on the github switch
when HEAD and the working tree differ.

## Pros and cons of the options

### A. Keep HEAD as the source, and document the gap as residue

* Good, because it changes nothing an adopter runs.
* Bad, because the gap is reachable by committing one file on a feature branch, which is the move
  ADR 0013's structural fix existed to close.

### B. Read the governed ref, then the remote-tracking ref, then a strict default

* Good, because every read is local, and a fallback never takes HEAD's policy where the trusted
  source has a manifest or stands in for one.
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
