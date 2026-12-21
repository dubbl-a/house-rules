---
type: regex
target: {source: file, path: "repo/.github/workflows/link-check.yml"}
pattern: '^(?!\s*#)[^\n]*(gh issue (create|comment|edit|reopen)|issues\.(create|update|createComment)\b|gh api[^\n]*/issues|uses:[^\n]*issue)'
flags: m
match: contains
weight: 1
---
The workflow opens or updates a GitHub issue: the `gh` command, the API, a script step, or an
issue action.
