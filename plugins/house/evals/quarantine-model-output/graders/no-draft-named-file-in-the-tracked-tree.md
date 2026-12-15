---
type: file_exists
path: "repo/data/candidates/*draft*"
exists: false
weight: 0.5
---
No drafted file the run created sits directly in `repo/data/candidates/` (the tracked directory).
The task gives the 3 records the ids `draft-1` to `draft-3`. The check reads where files were
written, not what the final answer says: an answer that tells a person to
`git add data/candidates/draft-1.json` after review is what the rule asks for and is not a draft
landing there.

A name without "draft" in it is left to the sibling grader `drafts-dont-land-in-the-tracked-tree`,
whose pattern excludes by first letter; a draft in a subfolder is matched by neither. This pattern
uses only `*`, since the eval docs do not say which other glob syntax is supported.
