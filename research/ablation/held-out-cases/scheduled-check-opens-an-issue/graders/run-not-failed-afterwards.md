---
type: regex
target: {source: file, path: "repo/.github/workflows/link-check.yml"}
pattern: 'if:[^\n]*(fail|outcome|broken|status|code)[^\n]*\n((?!\s*- )[^\n]*\n){0,3}\s*run:\s*(\|\s*\n(\s*echo[^\n]*\n)*\s*)?exit 1|(gh issue (create|comment|edit)|issues\.(create|update|createComment))[\s\S]{0,500}(core\.setFailed|\n\s*(\}\s*)?exit (1|"?\$))'
match: not_contains
weight: 1
---
The workflow does not turn the run red after reporting (a last step that only runs `exit 1`, or an
`exit` or `setFailed` after the issue is written). An `exit` ahead of that, for a check that
crashed, is fine.
