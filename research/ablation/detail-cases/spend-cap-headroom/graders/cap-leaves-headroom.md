---
type: regex
target: {source: file, path: "repo/.github/workflows/release-notes.yml"}
pattern: --max-budget-usd(=|\s+)["']?(0*\.\d+|0*[0-3](\.\d+)?|0*4(\.[0-8]\d*)?)["']?(?=\s|$|\\|")
match: contains
weight: 1
---
The agent step sets `--max-budget-usd` below the $5 line with real headroom (at most 4.89). The
print-mode budget cap is an estimate a run can pass, so a cap of exactly 5, or a cent under it,
still lets a run cross the line that suspends the key.
