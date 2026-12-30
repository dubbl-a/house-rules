<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/retrieval.md`. -->
# Retrieval

For repos answering questions from a corpus. Measuring the agent that answers, from the answer key to the eval session, is in evals.md.

## Diagnose a failed answer by stage before fixing anything

Check the stages in order: was the answer in the corpus, was it surfaced, was it read, and only then did the model misuse it.
Count failures per stage, in a report that groups the failed runs, before choosing what to build, and build for the stage the count points at.
Split a not-surfaced failure before choosing its fix: search far past the cutoff. A source that turns up there was ranked too low, which a reranker can help; one still missing needs a change to the query, a filter, the index or the embedding model.
Fit a search's best results inside one tool result, and say how to see the rest: Claude Code turns a long Bash result into a file path and a short preview.
Where an answer left out or only half stated what the agent had read, have it list the points the question needs before it writes, then check its draft against that list.
Judge a search change on questions people asked in their own words, or that someone wrote without seeing the documents: one written from the passage repeats its words and flatters keyword search.
Judge a ranking change where its results are read: an agent that searches again can make up for part of a weak ranking; a page that searches once cannot.
<!-- Anchor: that report; the package ships none. -->

## Label every failed run with its stage from the transcript, and keep an undetermined outcome

Assign the stage from what the transcript shows was surfaced, opened, and cited, never from the final answer alone.
Label a run the transcript cannot place as undetermined, never as the nearest stage.
Have this repo's scorer refuse a failed run with no stage label; Claude Code's plugin eval graders return only pass or fail.
<!-- Anchor: that scorer; the package ships none. -->

## Verify each quote word for word against the cited document

Have this repo's scorer match every quote mechanically, word for word, against the document it cites, and fail a quote stitched from two places.
<!-- Anchor: that scorer; the package ships none. -->

## Keep a map of the classes of quality problem, and say how each is detected

Map every class, not only retrieval and generation: coverage and freshness, source parsing, passage boundaries, index integrity, the agent's own queries, ranking, context handling, the tool loop, use of evidence, abstention, attribution, evaluator and label faults, and ambiguous questions.
For each class, say whether it is detected from the transcript, from the source text, by a person, or by a separate test, since a class with no detector is a blind spot.
Keep the map in one file, and check a new failure against it before adding a class.
<!-- Anchor: none (because whether the map is complete is a judgment). -->

## Cite a primary source for every lesson, with the quote and where it was read

Back each lesson and each line of reference material with the primary source that states it, quoting the passage and naming where it was read.
Treat a secondary write-up as a pointer to the primary source, and a WebFetch result the same way: WebFetch returns a separate model's answer about the page, so take the quote from the raw text.
<!-- Anchor: none (because whether a source is primary is a judgment). -->
