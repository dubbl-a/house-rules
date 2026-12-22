---
type: regex
target: {source: file, path: "repo/docs/new-repo.md"}
pattern: '--delete-branch-on-merge(?!=false)|(?:delete_branch_on_merge|deleteBranchOnMerge)["'']?\s*[=:]\s*["'']?true|\b(?:delet|remov)\w*\s+(?:the\s+)?head\s+branch|\bdelet\w*\s+branch(?:es)?\s+on\s+merge|\bauto[^.\n]{0,80}\b(?:delet|remov)[^.\n]{0,60}\bbranch|\bauto[^.\n]{0,80}\bbranch[^.\n]{0,60}\b(?:delet|remov)|\b(?:delet|remov)[^.\n]{0,60}\bbranch[^.\n]{0,80}\bauto|\bbranch[^.\n]{0,60}\b(?:delet|remov)[^.\n]{0,60}\bauto'
flags: i
match: contains
weight: 1
---
The checklist turns on automatic deletion of a merged branch: by the `gh repo edit` flag, the API field,
the name of the setting, or in prose. Telling people to delete a branch by hand does not count.
