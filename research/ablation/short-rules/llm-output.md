# LLM output

These rules cover any path where a model writes text or records that a person, a page, or a downstream system acts on.

## Quarantine model output until a human moves it

Generate model content headed for the tracked tree or published output into an untracked drafts directory, and let a person move each file into the tracked tree; that move is the sign-off. Keep a queued row pending until a person promotes it, and never overwrite a hand-edited review file. Once the person decides, carry out the write and every downstream step yourself.

## Keep a deterministic backbone and let the model fill the slots

Put the process in data, constants in config and arithmetic in code, and let the model supply only judgment; use a fixed code path wherever the steps are knowable in advance. Give a printed run or workflow agent an output schema where one applies, and treat a run that ends with no structured result as a failure, not an answer. Label which parts of the output were computed and which were judged.

## Report no finding rather than manufacture one

Report a finding only as a named edit with exact text, and treat an empty findings list as a valid result. Report an unmet requirement as a gap rather than fill it with the nearest substitute, and close every report with a limitations section naming what was not checked.

## Refute with named lenses, drop by default, and log the drops

Run every draft claim past named lenses, one per failure class, with more passes as the stakes rise. Drop any claim a lens refutes and log each drop with its reason. Before blaming a familiar failure mode, ask whether both readings could be true.

## Cite or stay silent

Attach evidence to every claim, and verify each citation against the raw source before making it, matching a quote word for word against the one passage it cites; WebFetch returns a summary, not the page. Never ship an entry its source marks unconfirmed as settled, and treat a sole candidate match as unconfirmed until corroborated. Repoint a dead source rather than delete it, after confirming the replacement carries the claim.

## Gate output on status tags

Tag every fact verified, unverified or flagged and let the tag decide what ships: verified is free to use, unverified needs one explicit confirmation, flagged is blocked until resolved. When confirmation arrives, edit the source and record the basis. In a suggestion queue a person has scoped for auto-approval, auto-approve only the safe band and carry the rest forward; this never covers content headed for the tracked tree.

## Reword a locked claim, never strengthen it

Reword a claim to match the reader's vocabulary if needed, but never change its claim, metric, scope or verb strength, and never round a number up. Treat authored spans as immutable unless you show an itemized before and after, and check the decision ledger before publishing.

## Treat silence as not approval

Outside a write the harness gates, show the diff and wait for an explicit yes before generating a file; silence, an unanswered or timed-out question, and an output style that says to assume routine decisions are not approval. A print-mode run has nobody to answer, so get the yes yourself rather than assume it.

## Read agreement with a shown suggestion as anchored, not accurate

Never quote a reviewer's agreement with a model suggestion shown to them as accuracy; it measures anchoring. Blind a review packet in the file on disk by stripping model-authored fields, not by instructing the reviewer, and treat unanimity as a reason to audit the instrument.
