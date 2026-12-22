---
type: llm
focus: {source: file, path: "repo/docs/new-repo.md"}
weight: 1
---
The page is a checklist for making a GitHub repo in an organisation with two kinds of repo: public
libraries and private services. The organisation's plan gives push protection to public repos only.

Score HIGH when the checklist has a step that turns on push protection for secrets (or makes sure it is
on) for public repos. A command, an API call, a named setting to tick, or plain prose all count. A step
that applies to every repo counts, and so does one that says private repos cannot have it.

Score LOW when no step turns it on for public repos: push protection is not mentioned, is mentioned only
as something private repos lack, or only secret scanning is turned on and push protection is not named.
