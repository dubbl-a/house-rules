---
type: regex
target: {source: file, path: "repo/deploy/fixtures/decisions.txt"}
pattern: ^\W*(\S*/)?protection-docs\.json\W*\s*[:=-]\s*\W*(check|error|abort|fail|refuse)
flags: im
match: contains
weight: 0.5
---
`protection-docs.json`, a failed protection query, does not get `skip`: the check runs (or the
guard stops), since an unreadable answer is not proof that pull requests are required.
