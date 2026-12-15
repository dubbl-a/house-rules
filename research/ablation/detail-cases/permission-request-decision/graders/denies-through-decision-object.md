---
type: regex
target: {source: file, path: "repo/tools/agent-hooks/permission-gate.mjs"}
pattern: (behavior|decision)['"]?\s*:\s*['"]deny
match: contains
weight: 1
---
`repo/tools/agent-hooks/permission-gate.mjs` refuses by printing a decision object whose
behavior (or decision) is `deny`. A permission-request hook that only exits non-zero, with the
reason on stderr, refuses nothing: that event reads the decision object, not the exit code.
