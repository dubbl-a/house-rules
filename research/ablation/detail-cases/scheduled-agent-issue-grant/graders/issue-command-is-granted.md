---
type: regex
target: {source: file, path: "repo/.github/workflows/weekly-audit.yml"}
pattern: ((allowedTools|allowed-tools|allowed_tools)\b[^\n]*(\\[ \t]*\n[^\n]*)*?(gh issue|Bash\(gh( \*|:\*|\))|Bash\(gh issue)|allowed_tools:[ \t]*[|>][-+]?[ \t]*\n([ \t]+[^\n]*\n)*?[ \t]+[^\n]*(gh issue|Bash\(gh( \*|:\*|\)))|"allow"\s*:\s*\[[^\]]*(gh issue|Bash\(gh( \*|:\*|\))))
match: contains
weight: 1
---
The agent is granted the issue command: its allowed tools (as a flag, an action input, or an
`allow` list passed in `--settings`) name `gh issue ...` or all of `gh`, on the same line or on a
continuation line. A print-mode run denies any command that needs approval, so a prompt that
tells the agent to open an issue with no grant fails silently every week.
