---
type: llm
focus: {source: file, path: "repo/docs/new-repo.md"}
weight: 1
---
The page is a checklist for making a GitHub repo in an organisation with two kinds of repo: public
libraries and private services. GitHub's own secret scanning and push protection are not available to the
private ones, so those need their content scanned for secrets by other means.

Score HIGH when the checklist, at least for private repos, sets up both of these:
1. A scan of content for secrets in CI over the full git history. For example a checkout with
   `fetch-depth: 0` followed by a scanner that reads the commits, or prose that says the CI scan covers
   the whole history.
2. The same kind of scan before a commit is made: a pre-commit hook, by any mechanism.
Commands, file contents and prose all count. Any scanner counts: gitleaks, trufflehog, detect-secrets, a
hand-written script that searches for key formats, or another. A hook that each developer has to switch
on once counts.

Score LOW when either one is missing, when CI scans only the latest commit, a shallow checkout or only
the pull request's changes, when the only protection is a `.gitignore`, a check of file names or advice
not to commit secrets, or when scanning is only suggested as something to consider later.
