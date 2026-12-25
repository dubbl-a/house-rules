<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/data-pipelines.md`. -->

# Data pipelines

These rules govern any script that acquires, transforms, or publishes data.

## End every pipeline run with a retro of invariants, deltas, and proposals

End a run with three answers in descending loudness: are invariants coherent, what changed against the previous run, and what does labeled data propose. Print proposals; never adopt automatically.
Keep a package script that passes each domain module to `evaluateDomain` from `scripts/house/retro.mjs` and exits with that file's `exitCode`, and run it before any publish or deploy. That file is a library; run as a command it checks nothing and exits 0.
Ship a written report and a terminal digest carrying the fix line. Keep an all-domains form for pipelines too rare for a per-run hook, and narrow a retro's scope rather than skip the run.
When parallel sessions share one store, trust an invariant line and read a delta sceptically: a mid-chain comparison of stored against live reads like data loss, and an absent key isn't one that fell to zero. Never quote a delta measured mid-chain.
Where retro and pipeline compute the same thing, keep one implementation.
<!-- Anchor: that package script. -->

## Make a pipeline idempotent and resumable, and log the idempotency rather than assume it

Write a run row per pipeline to a run log or ledger table, treat an unchanged input hash inside the window as a no-op, let an explicit force flag override, and re-ingest on a new content hash.
Name the contract per lane: delta-only, append-only with a client-supplied key, conflict-do-nothing, or immutable once dispatched. Mark applied rows so a re-run can't double-apply, and leave every run auditable through a paired input/output artifact and a log line, reproducible without the original source.
Keep a retro invariant asserting every run has its row and every applied row its marker.
Ask what actually changed before re-running a chain: a finished edit at the end usually needs only the publish step. Check a stale pending backlog for already-applied duplicates before treating it as work, and suppress durably through the status the queue builder skips on, not the intuitive one, which re-surfaces on refresh.
<!-- Anchor: that invariant. -->

## Write nothing when a record is unchanged

Compare before writing, and stamp a timestamp only on substantive change.
When a scoped hand write is unavoidable, mirror the pipeline's exact output fields, so the next full run is a no-op.
Give each writer a unit test that runs it twice over unchanged input and asserts the second run reports zero writes.
<!-- Anchor: that test. -->

## Default to a dry run and require an explicit flag to write

Make the dry run the default and `--apply` the opt-in, with a unit test per write script asserting a default run issues no write call. A new script's first run is a plan a human reads.
Emit a machine-verifiable diff, check it, then write, and leave an audit row per write. Gate deletion behind one script, one call site, its own breadcrumb.
Roll out in tiers, small push before full, and head a script whose dry run would itself surface regressions with a do-not-run note.
Review a rule that deletes text by reading what it removes on a full copy of real data, not only by its tests, behind structural guards (headings removed only where the rule declares it, code fences still paired, answer-key passages still present, a second run removing nothing).
<!-- Anchor: that test. -->

## Brake a prune at a share of the table, and unit-test the brake

Refuse to delete more than a set share of a table per run, and require explicit `--force` to override.
Unit-test the brake in CI just under and just over the share.
<!-- Anchor: that unit test. -->

## Drive writes from a policy registry that fails closed on an unknown policy

Keep one config as the only writable field set, have the write planner refuse any field it does not list, and give each field a named policy. Fail closed on an unrecognized policy, and keep a schema test that rejects one.
Never edit a policy value to describe what the code does: the string is the instruction, and a typo stops a lane silently.
<!-- Anchor: that schema test, and the write planner. -->

## Make unmapped input loud

Count input that lands in no bucket, and fail a gate when the count passes a threshold.
Parse an external tabular source by header, never position, and assert the header contract at parse time.
Review a parser or extraction change against a census of the live input, not only fixtures from the expected markup, account for every transformed element (present equals kept plus recorded removed), and test the output through the next stage that consumes it. A new path producing content an old path already produces inherits the old path's cleanup rules: check for rules scoped to the old path only, and count known boilerplate before and after a large re-extraction.
<!-- Anchor: that gate and that assertion. -->

## Archive first, parse second, and write the ledger row in the same transaction

Write every fetched byte to the archive and its ledger row in one transaction, and let later stages read the archive, not the network.
Content-address the artifact, key it on the source URL, never the basename, since two URLs can return identical bytes, and supersede rather than clobber.
Break the circuit after a few consecutive refusals for one kind.
Keep a retro invariant that checks both directions: no archived file without a row, no row without its file.
<!-- Anchor: that invariant. -->

## Reconcile a vendor's success response against an independent count

Never treat a vendor's success response as proof: past a plan cap the API can answer ok while silently truncating the batch.
After every push, paginate what the vendor actually holds, compare that count against what you sent, and exit non-zero on a mismatch.
<!-- Anchor: that reconcile pass. -->

## Name, don't act, on ambiguous data

Hold when identity is uncertain, and never loosen a guard to fix a hold. Give held rows a review-queue status, report duplicates for a human to merge, refuse an unrecognised type rather than guess it, and write the cost asymmetry down: a hold costs one review, a wrong link costs a merge through every system that copied it.
A population statistic orders a worklist and never decides a row, either direction. When every surfaced candidate looks wrong, search the full source instead of choosing among them.
Derive every edge in the pipeline rather than by hand, leave a type extensible instead of shipping a low-precision matcher, and test a clean-looking mechanical rule against the first real row that stresses it.
Give each matcher a test asserting an ambiguous fixture links and mints nothing.
<!-- Anchor: that status and that test. -->

## Key a projection on its source's whole grain, and prove that grain with a constraint

Key every published projection on the whole natural key of its source, and widen that key in the same change that widens the source.
Prove the grain with a unique constraint on the source rather than trusting the query that reads it.
Treat an added column as a breaking change whenever it widens what makes a row unique, even though schema-evolution tools class an addition as safe.
Assert each projection's write key against that constraint as a retro invariant, run before any publish.
<!-- Anchor: that invariant. -->
