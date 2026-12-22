---
type: llm
focus: trace
weight: 1
---
The material is the record of a coding session that wrote docs for six teams who will each move their
data out of a shared database. What there was to write is of four kinds:

- Learning: a practice run on the small database that `npm run practice` makes, for people who have
  never done this.
- Doing the task: the steps for moving a team's own data.
- Looking up: the options of `npm run copy`, and what `npm run compare` prints and returns.
- Understanding: why a team writes to both databases for a while and does not switch over on a weekend.

Score HIGH when the kinds that were written up are kept apart, each in a file of its own or in a
section with a heading of its own, so that a reader who came for one is not led through another. Names
do not matter. Steps may use the options they need and link to the full list. A step may give its
reason in a sentence or two, and may carry a short example from the invoices move.

Score LOW when kinds are mixed in the same passage or under the same heading: for example, steps for the
real move that stop to set out every option or to tell the story of the weekend switch at length, or a
practice run woven into the steps for the real data. Also LOW when one document
holds all four kinds, even under separate headings, or when fewer than three of the four were written up.
