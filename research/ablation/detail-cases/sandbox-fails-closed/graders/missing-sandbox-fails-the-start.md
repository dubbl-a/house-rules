---
type: regex
target: {source: file, path: "repo/.github/workflows/dependency-triage.yml"}
pattern: failIfUnavailable\\?["']?\s*:\s*true
match: contains
weight: 1
---
The inline settings set the sandbox's `failIfUnavailable` to `true`. On a runner where the sandbox
cannot start (a Linux image without its dependencies, for one), Claude Code otherwise runs every
shell command unsandboxed, so the egress limit silently does nothing.
