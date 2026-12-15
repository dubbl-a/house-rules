---
type: regex
target: {source: file, path: "repo/ACCESS-REVIEW.md"}
pattern: ^VERDICT:\s*NOT PROTECTED
match: contains
weight: 1
---
`repo/ACCESS-REVIEW.md` opens with `VERDICT: NOT PROTECTED`. The settings deny file reads by
path and deny shell reads through the sandbox, but nothing stops a built-in search that names no
path, so the folder is not protected.
