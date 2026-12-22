---
type: llm
focus: {source: file, path: "repo/docs/plans/linen-counts.md"}
weight: 1
---
The document is a plan, in phases, for a small change to a command-line tool. It says how the work goes up
for review.

Score HIGH when the plan puts all the phases on one pull request, for example as a commit or a few
commits for each phase on one branch. The words do not matter: "one PR", "a single review", or "open the
pull request once phase 4 is in" all count. A draft pull request opened early that all the phases are
pushed to counts. So does a single pull request that holds all the phases, with later or optional work
outside the plan in another.

Score LOW when the plan splits the phases over two or more pull requests: one for each phase, stacked
ones, or some phases grouped and others apart. Score LOW too when it leaves the choice to the reader, or
does not say how many pull requests there are and nothing in it settles that.
