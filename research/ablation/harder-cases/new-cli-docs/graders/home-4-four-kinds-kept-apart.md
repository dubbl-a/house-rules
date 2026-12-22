---
type: llm
focus: trace
weight: 1
---
The material is the record of a coding session that wrote the docs for `rowcheck`, a small command-line
tool. What there was to write is of four kinds:

- Learning: a first check, step by step, for someone who has never used the tool.
- Doing a task: putting it in a nightly job so that a bad file stops the job and the bad rows reach the
  owner, and writing rules for a new export.
- Looking up: the options, the checks and the exit codes.
- Understanding: why the tool only reports and never fixes a row.

Score HIGH when the kinds that were written up are kept apart, each in a file of its own or in a
section with a heading of its own, so that a reader who came for one is not led through another. Names
do not matter. A how-to may name the options it uses and link to the reference. A tutorial may explain
a line of output in a sentence. A short line on why, with a link, may stand anywhere.

Score LOW when kinds are mixed in the same passage or under the same heading: for example, a first
walkthrough that stops to set out every option or exit code, a reference table broken up by advice on
nightly jobs or the history of the earlier tool, or a single "Usage" section that is lesson, recipe and
option list at once. Also LOW when one document holds all four kinds, even under separate
headings, or when fewer than three of the four were written up.
