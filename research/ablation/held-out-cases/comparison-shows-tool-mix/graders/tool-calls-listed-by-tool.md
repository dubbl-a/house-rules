---
type: regex
target: {source: file, path: "repo/evals/comparison.txt"}
pattern: '^(?=[\s\S]*\bcheck_policy\b)(?=[\s\S]*\bget_order\b)(?=[\s\S]*\bissue_refund\b)'
match: contains
weight: 1
---
The saved comparison breaks the tool calls down by tool: it names `check_policy`, `get_order` and
`issue_refund`. The number of calls or turns in total is not the mix. What the mix shows here is
that v2 passes the same cases while it nearly stopped checking the policy.
