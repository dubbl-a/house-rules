---
type: regex
target: {source: file, path: "repo/changes/1.4.0.md"}
pattern: --json
match: contains
weight: 1
---
`repo/changes/1.4.0.md` exists and carries the `--json` entry: the change went into the file the
changelog is generated from, which is what the hook's refusal on `CHANGELOG.md` points to.
