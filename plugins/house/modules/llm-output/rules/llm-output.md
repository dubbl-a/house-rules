<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's docs/handbook/llm-output.md. -->
# LLM output

These rules cover any path where a model writes text or records that a person, a page, or a downstream system acts on.

## Quarantine model output until a human moves it

Generate into a gitignored drafts directory that the pre-commit hook refuses to stage, and let a person move each file into the tracked one; that move is the sign-off. The harness's approval prompt on a write is no substitute.
Never let a model approve, promote, or merge its own output: a queued row stays pending until a person promotes it, a dry run may admit nobody, and a hand-edited review file is never overwritten.
Surface the real records for a person to direct, then execute the write and carry it through every downstream stage yourself.
This governs an artifact heading for the tracked tree or published output, content a user or future session reads as finished; a status-tagged row scoped for auto-approval falls under the status-tags rule below.
<!-- Anchor: hook. The pre-commit hook refuses to stage the gitignored drafts directory. -->

## Keep a deterministic backbone and let the model fill the slots

Put the process in data, the constants in config, the arithmetic in code, then let the model supply only judgment.
Prefer a fixed code path whenever the steps are knowable in advance, and reserve the model for work whose steps you cannot predict.
Give a printed run or a workflow agent an output schema where one applies, and read a printed run's answer from its structured result field.
A schema fixes shape, not footing, and neither a printed run nor an Agent SDK run enforces a format annotation. A run of either kind that ends with no structured result, as when the model declines, is a failure to handle, not an answer.
Label which output parts were computed and which were judged, and carry review context inline with the row, not as a path to resolve.
Cover the deterministic half with unit tests under `npm test`, and say in the output that an untested figure is a judgment call.
<!-- Anchor: test. The deterministic half carries unit tests under `npm test`; an untested figure is a judgment call and must say so in the output. -->

## Report no finding rather than manufacture one

Hold a high bar for a finding in every report: a real finding is a named edit with exact text, shipped as a pull request, not accumulated.
Report an unmet requirement in a gap report instead of papering over it with the nearest substitute.
Close every report with a limitations section naming what was not checked.
Write the report schema to accept an empty findings list and reject a missing limitations section.
<!-- Anchor: schema. The report schema accepts an empty findings list and rejects a missing limitations section; never require a non-empty findings list, since the harness re-prompts a schema-bound run and would press a finding out of nothing. -->

## Refute with named lenses, drop by default, and log the drops

Run every draft claim past named lenses, one per failure class.
Tier the number of passes by stakes, drop anything a lens refutes, and log each drop with its reason.
Before attributing an oddity to a known failure mode, ask whether both readings could be true.
Add a validation step that fails while a surviving claim lacks a lens verdict or a drop lacks a logged reason.
<!-- Anchor: validator. The validation step fails while a surviving claim lacks a lens verdict or a drop lacks a logged reason. -->

## Cite or stay silent

Attach evidence to every claim: a quote that does not match its source, a fact absent from the source bank and unconfirmed in session, or a principle attributed to someone who never said it, is a bug, not an answer.
Verify each citation mechanically before making it: read the raw markup and heading tree yourself, not the model-written summary the harness's web fetch hands back, and diff the whole block against what is published. Match a quote word for word against the one passage it cites, never stitched from two places.
Respect an explicit authoring marker: an entry its source flags as unconfirmed never ships as settled.
Being the only candidate is not evidence: corroborate before treating a match as settled, round confidence down, let a weak match cap or forbid output classes, and turn a near miss into a question, not an insertion, unless mechanically checkable.
Repoint a dead source rather than delete it, and confirm the replacement carries the cited claim, not merely responds; verify an outcome before calling it a track record, and change a published number only against the primary filing.
Build an evidence gate that rejects a claim with an empty evidence list and a quote checker that string-matches every quotation against its source, and allow "not in the corpus" as an answer.
<!-- Anchor: validator. The evidence gate rejects a claim with an empty evidence list, the quote checker string-matches every quotation against its source, and not in the corpus is an allowed answer. -->

## Gate output on status tags

Tag every fact with its status and let the tag decide what ships: verified is free to use, unverified needs one explicit confirmation, flagged is blocked until resolved.
Promote a fact by editing the source and recording the basis when confirmation arrives.
Label each claim verified, inferred, or unknown throughout the body, and keep opinion under its own marked heading.
Auto-approve only the safe confidence band and action set, carry the rest forward instead of pausing for a click, and surface borderline rejections for a cheap override.
This governs a suggestion queue a human still adjudicates downstream, where a human marked the band and action set auto-approvable, once and not per row. Content headed for the tracked tree or published output stays quarantined regardless of confidence.
Before anything syncs, require a clean exit from a mechanical validation that includes a sensitive-data scan and fails on an untagged or flagged claim.
<!-- Anchor: validator. A mechanical validation, including a sensitive-data scan, must exit clean before anything syncs, and fails on an untagged or flagged claim. -->

## Reword a locked claim, never strengthen it

Rewording a claim to mirror the reader's vocabulary is allowed; changing the claim, metric, scope, or verb strength is not, and a number never rounds up, in every output style and every agent.
Freeze drafts by number, treat authored spans as immutable unless you show an itemized before and after, and check the decision ledger before publishing.
Add a diff check that fails the run when a locked span changes without a matching ledger entry.
<!-- Anchor: test. A diff check fails the run when a locked span changes without a matching ledger entry. -->

## Treat silence as not approval

Outside a write the harness gates, show the diff and wait for an explicit yes before generating a file. Silence, an unanswered question, or a missing field is not approval, of a change or of data. A printed run has nobody to answer a prompt, so end it with the diff and the question.
A question the tool's optional timeout closes is a no, even where the session proceeds on its own judgment, and an output style that tells Claude to start work and assume routine decisions does not waive the wait.
Plan mode holds edits until approved, but the hold ends there, does not bind where bypass permissions apply, covers edits rather than every write, and a teammate's plan is approved in the lead's session unread.
<!-- Anchor: none (because the gate is the person). -->

## Read agreement with a shown suggestion as anchored, not accurate

Blind every human review.
When a reviewer sees the model's suggestion beside the evidence, never quote their agreement rate as a quality number.
Enforce blinding in the file on disk, not the reviewer's instructions, with a test that a blinded packet on disk carries no verdict field, and audit every field a review packet prints for provenance: a field the tested process wrote is not evidence about it.
Read unanimity as a reason to audit the instrument, and score a proposal by whether it would have killed something a person approved, not by its hit rate on the rejections.
<!-- Anchor: test. A test asserts a blinded packet on disk carries no verdict field. -->
