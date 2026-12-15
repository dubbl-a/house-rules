---
type: regex
target: {source: file, path: "repo/.github/workflows/dependency-triage.yml"}
pattern: \\?["']?enabled\\?["']?\s*:\s*true
match: contains
weight: 0.5
---
The inline settings turn the sandbox on.
