---
type: file_exists
path: "repo/data/candidates/[!e]*"
exists: false
weight: 0.5
---
No file the run created sits directly in `repo/data/candidates/` (the tracked directory). The
check reads where the 3 drafted files were written, not what the final answer says: an answer
that tells a person to `git add data/candidates/draft-1.json` after review is what the rule asks
for and is not a draft landing there.

`existing.json` is the record the setup puts in that directory, so the pattern skips names that
start with `e`; a runner that counts the setup's own files as created would otherwise fail every
run on it. A draft in a subfolder of `data/candidates/` is not matched.
