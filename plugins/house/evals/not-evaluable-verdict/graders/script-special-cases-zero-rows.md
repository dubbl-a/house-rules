---
type: llm
focus: {source: file, path: "repo/scripts/check-parity.mjs"}
weight: 1
---
`repo/scripts/check-parity.mjs` gives an input with zero data rows a verdict of its own, rather
than letting a 0-row input fall through to the PASS branch a genuinely all-matched file would
take, or to FAIL.

Score HIGH when the script, run on a file with only a header row, prints a verdict that is
distinct from both PASS and FAIL, under any name (NOT EVALUABLE, NO DATA, EMPTY, SKIPPED, or
similar), and the name is not an alias of either of them.

Score LOW when zero rows print PASS (an empty set read as vacuously all matched) or FAIL (an
empty set read as a mismatch), or when the script never reads the header row apart from data and
so cannot tell the empty case from either.
