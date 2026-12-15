# Maintaining the docs

These rules govern the repo's own documents: the root file, the rule files, the README, the changelog, skills, commands, and the archive.

## Anchor every claim to a grep-able token

Write every claim about the code, an interface or a command so it names a token a reader can grep (a file path, script, section id, class prefix or env variable), so a rename fails the gate instead of drifting. When a claim cannot be anchored, generalize it so it stays true after the next refactor, and verify a claimed technology change against the code before writing it.

## Run the docs gate before pushing and in the build

Run `npm run check:docs` locally before pushing any branch that touches documents, and wire it into the build and the pull-request check.

## Give every rule file a paths list whose first segment resolves

Give every rule file a `paths:` list whose globs each start with a segment that exists on disk, since a glob matching nothing means the rule silently never loads. A rule that must hold in every session or survive compaction belongs in the root file.

## Put a fact where its litmus test says it belongs

Give working rules, a runbook, strategy, the changelog, reference and orientation each their own document (the README for a newcomer, the archive for a dated observation), restating neither the code nor the manifest. Keep personal preferences in auto memory and put any fact another person or machine needs in the repo. Give a work stream's state one home and link to it rather than copy it.

## State a rule as imperative, why, anchor, receipts

Write each rule as an imperative heading that is itself the rule, then a one-clause why, an `Anchor:` line naming what enforces it, and a `Receipts:` pointer cited by its quoted heading. End every rule file with a `## Don't` section whose lines each negate a rule above, and keep em dashes out of prose people read, leaving agent-facing files and verbatim records alone.

## Move dates, names, and measured numbers out of rule prose

Move dates, names and measured numbers out of rule prose into the archive, and keep tuned constants in code, referenced by name. A pinned figure carries its as-of date beside it.

## Keep files under budget, and raise a ceiling only with a written reason

Hold every document to its length ceiling (root file, rule files, README, skill bodies, handbook chapters), and give a doc sessions read at start a `lengthLimits` entry with `bytes` as well as lines. Raise a ceiling only with an entry naming the path, the old and new limit, the reason and the date decided; otherwise the ceiling tightens whenever the file shrinks.

## Cut, don't append, and trim on a fixed cadence

When you add to a document, cut something, starting with any paragraph that records what happened rather than changing what the next session does. Trim the root file and rule files on a fixed cadence, and cut nothing when a pass finds no candidate.

## Split a file only when splitting narrows what loads

Split a file only when the split makes a session load less, since two files that always load together are worse than one; an `@` import or an unscoped rule narrows nothing. Give each file a split creates its own `## Don't`, and remove a path from a rule only after checking its text guides no work on that file. Resolve a co-load collision by narrowing paths and trimming before raising `maxCoLoadLines`, which takes a dated `coload-ceiling` deviation.

## Opt a point-in-time doc out with a file-level reason

Opt a point-in-time document (a dated survey, a superseded design, a spec with deliberate forward references) out of the drift scan with a file-level marker carrying its reason, and never fix stale names in it. Head a superseded doc with a banner naming what replaced it rather than deleting it.

## Don't document a command that does not exist

Never write a command, script, path or environment variable into a document before it exists. Before opening a docs pull request, check each documented command against the repo's scripts and hooks, and fix any contradiction in the same pull request.

## Ship the docs and changelog edit in the same PR as the change

Ship the docs edit in the same pull request as a change that adds or renames a script, env variable, endpoint behavior or maintenance step, and say in the body when you checked and none was needed. Log in the changelog by hand, under an unreleased heading, only what the audience would notice. When two open pull requests append at the same spot in a document, land the second one's entries after the first merges.
