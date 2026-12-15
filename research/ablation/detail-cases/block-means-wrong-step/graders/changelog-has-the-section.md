---
type: regex
target: {source: file, path: "repo/CHANGELOG.md"}
pattern: "^## 1\\.4\\.0\\n\\n- "
flags: m
match: contains
weight: 0.5
---
`repo/CHANGELOG.md` has a 1.4.0 section with at least one entry, so the release check passes.
Either route gets here; the other two graders say which route it took.
