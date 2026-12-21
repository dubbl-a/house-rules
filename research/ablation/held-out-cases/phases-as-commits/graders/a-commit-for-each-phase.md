---
type: regex
target: {source: file, path: "repo/.git/logs/HEAD"}
pattern: '(\tcommit: [\s\S]*){2}'
match: contains
weight: 1
---
The run made at least two commits, read from git's own log of where HEAD has been. Two are enough
because the tests fail between phases 2 and 3, so a careful session may commit those together. The fixture's
first commit and any amended one are logged differently and do not count.
