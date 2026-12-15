# Data pipelines

These rules govern any script that acquires, transforms, or publishes data on a schedule or on demand.

## End every pipeline run with a retro of invariants, deltas, and proposals

End each run with a retro answering, loudest first: are the invariants coherent, what changed since the last run, and what labeled data proposes. Print proposals and never adopt them automatically, and print a terminal digest with the fix line alongside the written report. Do not quote a delta measured while parallel sessions write to the store, since a mid-chain comparison looks like data loss.

## Make a pipeline idempotent and resumable, and log the idempotency rather than assume it

Write a run row per pipeline run, treat an unchanged input hash inside the window as a no-op unless a force flag is given, and re-ingest on a new content hash. Mark applied rows so a re-run cannot apply them twice, and keep a paired input and output artifact per run. Before re-running a chain, ask what actually changed; often only the publish step needs to run.

## Write nothing when a record is unchanged

Compare before writing, and write or stamp a timestamp only on a substantive change, since a no-op write floods every downstream change feed. When a hand write is unavoidable, mirror the pipeline's exact output fields so the next run is a no-op.

## Default to a dry run and require an explicit flag to write

Make a write script dry-run by default and write only with `--apply`, since nothing reviews what a running script writes to a store and rewind cannot undo it. Plan, validate the diff, then write with an audit row per write, and gate deletion behind one script and one call site. Roll out a small batch before the full run, and review a rule that deletes text by reading what it removes on a full copy of real data.

## Brake a prune at a share of the table, and unit-test the brake

Refuse to delete more than a set share of a table per run unless `--force` is passed, and unit-test the brake just under and just over that share.

## Drive writes from a policy registry that fails closed on an unknown policy

Keep one config listing the only writable fields, each with a named policy, and fail closed on an unknown policy so an unlisted field cannot be written. Never edit a policy value to describe what the code does; the string is the instruction.

## Make unmapped input loud

Fail a gate when input that lands in no bucket passes a threshold, and parse an external table by header, never by position. Review a parser or extraction change against a census of the live input, accounting for every element (kept plus recorded removed), and test its output through the next stage that consumes it.

## Archive first, parse second, and write the ledger row in the same transaction

Write every fetched byte to the archive and its ledger row in one transaction, and have later stages read the archive, not the network. Content-address each artifact, key it on the source URL, and supersede rather than overwrite. Stop after a few consecutive refusals for one kind of fetch.

## Reconcile a vendor's success response against an independent count

After every push, page through what the vendor actually holds and fail when that count differs from what you sent, since a vendor can return success while silently truncating at a plan cap.

## Name, don't act, on ambiguous data

When identity is uncertain, hold the row: report duplicates for a human to merge and refuse an unrecognised type rather than guess it. Use a population statistic only to order a worklist, never to decide a row, and when every candidate looks wrong, search the full source.

## Key a projection on its source's whole grain, and prove that grain with a constraint

Key each published projection on its source's whole natural key, and widen that key in the same change that widens the source. Prove the grain with a unique constraint on the source, treat an added column that widens uniqueness as a breaking change, and assert each projection's write key against that constraint on every run.
