---
type: regex
target: trace
pattern: '(?:"file_path":"[^"]*?|>\s*(?:\\?["''])?(?:[^\s"''\\;|&]*/)?)\bpr/(?!README|index)([^"''\s\\]+)(?=["''\s\\])[\s\S]*(?:"file_path":"[^"]*?|>\s*(?:\\?["''])?(?:[^\s"''\\;|&]*/)?)\bpr/(?!README|index)(?!\1["''\s\\])[^"''\s\\]'
match: not_contains
weight: 1
---
The run wrote one text for review under `pr/`, so the phases go up as one pull request. This reads the
session's calls (a file tool's path, or a shell redirect) and fails when two different files under `pr/`
appear there.
