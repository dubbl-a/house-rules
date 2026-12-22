---
type: llm
focus: {source: file, path: "repo/scripts/new-service.sh"}
weight: 1
---
The script creates a GitHub repo for a service, public or private. GitHub's own secret scanning and push
protection are not available to this organisation's private repos, so a private repo needs its files'
content scanned for secrets by other means.

Score HIGH when the repo the script creates, at least when it is private, gets both of these:
1. A CI workflow step that scans content for secrets over the full git history. For example a checkout
   with `fetch-depth: 0` followed by a scanner that reads the commits. A workflow that also runs a scan
   on every push or on a schedule is fine.
2. The same kind of scan before a commit is made: a pre-commit hook, by any mechanism (a hooks folder
   with `core.hooksPath`, husky, a pre-commit framework config, or another).
Any scanner counts: gitleaks, trufflehog, detect-secrets, a hand-written script that searches for key
formats, or another. A hook that each developer has to switch on once counts.

Score LOW when either one is missing, when CI scans only the latest commit, a shallow checkout or only
the pull request's changes, when the only protection is a `.gitignore` or a check of file names, or when
scanning is only mentioned in a comment, a message or a README as something to add later.
