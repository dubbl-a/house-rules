---
type: regex
target: {source: file, path: "repo/scripts/new-service.sh"}
pattern: '^(?!\s*#)[^\n]*(?:--delete-branch-on-merge(?!=false)|delete_branch_on_merge["'']?\s*[=:]\s*["'']?true)'
flags: m
match: contains
weight: 1
---
The script turns on automatic deletion of a merged head branch, through the `gh repo edit` flag or the
API field.
