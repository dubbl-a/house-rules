<!-- docs-drift-ignore-file: receipts chapter; dates, issue numbers, and outside paper ids are the point -->
# Retrieval

## Why this exists

A repo that answers questions from a corpus can fail at any stage between the corpus and the answer: the answer may not be in the corpus, may be in it but never surfaced, may be surfaced but never read, or may be read and then misused, and a score alone says only that the answer was wrong. This chapter is the evidence behind each rule in `plugins/house/modules/retrieval/rules/retrieval.md`. The rules are Part 2 of issue #111, domain rules a consuming repo earned on 2026-09-30 in its first agent-driven eval run, and the issue lists the primary sources behind its map of quality problems.

The module is opt-in: `house init` leaves it off, and a repo whose `house.json` predates it has no key for it, which render also reads as off, so a resync never adds it. A repo turns it on with `house enable retrieval`, which prints the paths the `retrievalRoots` and `retrievalGlobs` slots resolve to there before anything is written. The default roots are `retrieval/`, `rag/`, `corpus/`, `evals/`, and `eval/`; render drops any whose first segment does not exist in the repo, so a repo keeping its corpus elsewhere names that path in `retrievalGlobs`.

The issue states its own reservations, kept here: the evidence is one consuming repo, one day, and one model; the handbook's standard is that a new subsystem's rules start in the repo that needs them; Part 2 would be stronger after the consuming repo has acted on its findings and re-measured; and it only earns a module if another repo runs retrieval. Shipping the module default off is how this package answers them: no adopter inherits it until a repo that runs retrieval enables it.

Measuring the agent, from the answer key to the eval session, stays in `evals.md`. The quote rule is stated both here and in `llm-output.md`'s citation rule, because `llm-output` turns on by detection and enabling this module does not turn it on; the two state the same check for a repo that has one module and not the other.

## Diagnose a failed answer by stage before fixing anything

Issue #111 orders the check: was the answer in the corpus, was it surfaced, was it read, and only then did the model misuse it. Receipt: in the consuming repo's first run, almost every diagnosable failure was after the document had been read, which reversed the planned order of work.

The split of a not-surfaced failure was added on 2026-12-29. Lin, Nogueira and Yates, *Pretrained Transformers for Text Ranking* (arXiv 2010.06467, section 3.2, read in the PDF text): "if first-stage retrieval fails to return relevant passages, the reranker cannot conjure relevant results out of thin air." Receipt: in one consuming repo, replayed over 420 saved agent runs on 21 real questions, the results list held 39.5% of the needed passages and the first 50 results held 62.7%. So about a quarter of the needed passages were ranked too low, and over a third were missing even from the first 50, where a reranker reading those 50 could not reach them.

The line on which questions to judge by was added the same day. Karpukhin et al., *Dense Passage Retrieval* (arXiv 2004.04906, section 5.1, read in the PDF text), on one dataset: "the annotators wrote questions after seeing the passage. As a result, there is a high lexical overlap between passages and questions, which gives BM25 a clear advantage." Receipt: in a second repo, one keyword search put the answer in its first five results for 27 of 36 questions written from the documents, and for 7 of 36 that came out of a real work session. Searching by meaning instead answered 34 and 22, so the same change was worth 7 questions on the first set and 15 on the second.

The line on what one search prints was added on 2026-12-30. Claude Code's tools reference, on a valid Bash result, read at 2.1.358: "Inline up to roughly 30,000 characters by default. Past that, the path of a file saved to the session directory and truncated past 64 MiB, plus a preview of up to 2,000 characters. Claude can read or search the file for the rest" (https://code.claude.com/docs/en/tools-reference). So what lies outside the preview costs another call to read, or stays unread. The `bashOutputMaxChars` setting raises the limit. Receipt: in one consuming repo, 114 of 177 searches in 162 sessions arrived as a path and a preview. With the best of each list printed first and the text kept under the limit, 10 of 353 did. The sessions answered as many questions right as before, in less time and with fewer tokens, though a faster search came in the same change.

The line on where to judge a ranking was added the same day. Sharifymoghaddam et al., *ACARe: Agent-Context-Aware Reranker for Iterative Search* (arXiv 2610.35840, a preprint, Tables 1 and 2, read in the PDF text): over the same first-stage retrievers, the same reranker (Qwen3-Reranker-4B) added 5.2 points of nDCG@10 when each question was searched once, and 0.7 to 2.5 points under five agents that search again. Those agents also choose and rank what they gathered, so searching again is not the only difference. Receipt: in one consuming repo, 162 questions were answered with and without a reranker. Whole sessions, which could search again and query the database, answered 158 right either way. From the printed results of one search, the same model answered 156 right with it and 145 without.

The line on listing the points was added the same day. Tu, Kurumthottam and Suel, *Decompose, Estimate, Select: Coverage-Aware Context Construction for Long-Form RAG* (arXiv 2610.40314, a preprint, abstract and Table 4, read in the HTML text): "ground-truth oracle retrieval, despite substantially higher retrieval coverage, delivers no more nugget coverage to the answer than our estimated selection". There, a 7B model that named the evidence its first answer had under-used and then wrote again raised the share of vital points its answer fully supported from 0.338 to 0.406, and to 0.424 after a second pass, over 53 questions. Asking for a revision later is a different step: in Chen et al., *Beyond Single-shot Writing* (arXiv 2601.13217, a preprint, read in the HTML text), on reports revised after feedback, "coverage scores predominantly decrease from Turn 1 to Turn 2". Receipt: in one consuming repo, 162 sessions on 33 real questions had 92% of the facts that matter on the screen and stated 56% of them in full. With the step added, on 21 of those questions, the share stated in full went from 58.5% to 67.4% (99% interval of the gain, 2.5 to 16.8 points), and a blind model judge preferred its answers on 20 questions and the old ones on none. The price was 21% more tokens and answers 19% longer. Three more changes tried on top of it gained 1.3 points or less, with a fact stated in part counted as half: a larger model, wording that asked for more detail, and one answer merged from two or three.

## Label every failed run with its stage from the transcript, and keep an undetermined outcome

Issue #111 labels every failed run with its stage from the transcript, using what was surfaced, what was opened and what was cited, and keeps an explicit undetermined outcome. A final answer alone cannot tell "never found" from "found and ignored"; the transcript's record of what was surfaced, opened, and cited can. The issue's comment adds that a failure label in a log is a summary to be read behind and corrected (the evals chapter's section on splitting a score gap carries its receipt).

## Verify each quote word for word against the cited document

Issue #111 verifies quotes mechanically, word for word, against the cited document, and treats a quote stitched from two places as a failure. The same clause extends `llm-output.md`'s citation rule; it is stated here as its own rule because a retrieval adopter can have `llm-output` off.

## Keep a map of the classes of quality problem, and say how each is detected

Issue #111 asks for a map of the classes of quality problem, not only retrieval and generation: coverage and freshness, source parsing, passage boundaries, index integrity, the agent's own queries, ranking, context handling, the tool loop, use of evidence, abstention, attribution, evaluator and label faults, and ambiguous questions. For each, the map says whether it is detected from the transcript, from the source text, by a person, or by a separate test.

The issue lists the primary sources behind the map: Barnett et al. (arXiv 2401.05856), Joren et al. (2411.06037), Chen et al. (2309.01431), Liu et al. (2307.03172), Gao et al. (2305.14627), Shankar et al. (2404.12272), Cemri et al. (2503.13657), Zhang et al. (2412.02592), Yang et al. (2406.04744), Min et al. (2004.10645), Greshake et al. (2302.12173), and Anthropic's engineering posts on agent evals and tool design.

## Cite a primary source for every lesson, with the quote and where it was read

Issue #111: lessons and reference material cite primary sources only, with the quote and where it was read. The rule names the risk rather than the "only": a summary of a summary drifts from what was found, and a citation without a quote and a location cannot be checked. The WebFetch clause rests on the harness's own docs: for most fetches WebFetch runs the prompt "in a separate model call, and Claude receives the result of that call rather than the raw page," which the page calls "lossy by design" (https://code.claude.com/docs/en/tools-reference#webfetch-tool-behavior, read at Claude Code 2.1.306).

## Sources

- Issue #111, Part 2 and its reservations, and the comment's item 6 on failure labels.
- The eleven arXiv papers and the Anthropic engineering posts the issue lists behind the quality-problem map; cited as the issue names them, not read for this chapter.
- Lin, Nogueira and Yates (arXiv 2010.06467) and Karpukhin et al. (arXiv 2004.04906), each quoted from the PDF text on 2026-12-29.
- Sharifymoghaddam et al. (arXiv 2610.35840), figures from Tables 1 and 2 in the PDF text, and Claude Code's tools reference at 2.1.358, both read on 2026-12-30.
- Tu, Kurumthottam and Suel (arXiv 2610.40314) and Chen et al. (arXiv 2601.13217), each quoted from the HTML text on 2026-12-30.
