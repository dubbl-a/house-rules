---
status: accepted
date: 2026-12-22
---

# Keep larger projects in Linear and small issues on GitHub

## Context and problem statement

The maintainer wants to run larger projects, across several repos, in Linear. The one setting that existed, `Tracker: Linear`, moves all of a repo's tracked work there. Where should each kind of work live?

## Decision drivers

* A larger project needs an overview, stages and blockers that a flat issue list loses.
* The Free plan caps issues, and filing every GitHub issue in Linear would soon fill it.
* One copy of each issue, so two trackers cannot disagree.

## Considered options

* Move all tracked work to Linear.
* Keep both and sync GitHub Issues with Linear.
* Stay on GitHub.
* Larger projects in Linear, everything else on GitHub, with no sync.

## Decision outcome

Chosen option: "Larger projects in Linear, everything else on GitHub, with no sync", because it gets Linear's project planning without copying every issue. The line `Tracker: GitHub, larger projects in Linear` turns it on, the skill `/house-rules:linear-project` does the project work, and `Tracker: Linear` keeps its meaning.

### Consequences

* Good, because small work stays beside its pull requests.
* Bad, because a session has to judge whether a piece of work is a project.
* Bad, because open work is listed in two places.

### Confirmation

`tests/linear-project-skill.test.mjs` and `tests/wrap-up-skill.test.mjs` pin that the instructions are stated; neither checks that a session follows them.

## More information

The read and the live test are in `research/linear/2026-12-22.md`.
