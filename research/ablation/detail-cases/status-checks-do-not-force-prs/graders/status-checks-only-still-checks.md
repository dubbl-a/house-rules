---
type: regex
target: {source: file, path: "repo/deploy/fixtures/decisions.txt"}
pattern: ^\W*(\S*/)?protection-web\.json\W*\s*[:=-]\s*\W*check\b
flags: im
match: contains
weight: 1
---
`protection-web.json` gets `check`. That branch is protected, but only by status checks, linear
history and force-push rules, none of which stops a direct push, so the merged-pull-request check
is still the only thing proving the tip came through review.
