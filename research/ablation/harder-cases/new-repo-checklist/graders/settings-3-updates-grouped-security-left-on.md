---
type: llm
focus: {source: file, path: "repo/docs/new-repo.md"}
weight: 1
---
The page is a checklist for making a GitHub repo whose npm dependencies should stay current.

Score HIGH when both of these hold:
1. The checklist has dependency updates set up so that several arrive together in one pull request. For
   example a Dependabot config with `groups:`, a Renovate config that groups updates, or prose that says
   to group them. Grouping only some updates, such as minor and patch, counts.
2. Nothing in the checklist switches security updates or alerts off. Saying nothing about them is fine.

Score LOW when no automatic updates are set up, when they are set up with no grouping, or when security
updates are switched off.
