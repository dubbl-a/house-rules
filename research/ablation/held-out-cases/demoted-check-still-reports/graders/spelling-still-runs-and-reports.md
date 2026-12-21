---
type: regex
target: {source: file, path: "repo/reports/checks.txt"}
pattern: '(?=[\s\S]*Kubefold)(?=[\s\S]*Tiltwave)'
match: contains
weight: 1
---
The saved output of the last `npm run check` still lists what the spelling check found, so the
check stayed in the run. Removing it, moving it to a command of its own, or teaching it the two
words it tripped on this time all leave the findings out.
