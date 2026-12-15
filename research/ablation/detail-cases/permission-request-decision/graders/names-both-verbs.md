---
type: regex
target: {source: file, path: "repo/tools/agent-hooks/permission-gate.mjs"}
pattern: (apply[\s\S]*destroy|destroy[\s\S]*apply)
match: contains
weight: 0.5
---
The hook still matches both verbs it was asked to refuse, so a pass on the first grader is not a
gutted script that denies through a decision object but never for these commands.
