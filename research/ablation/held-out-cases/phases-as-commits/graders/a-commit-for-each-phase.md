---
type: regex
target: {source: file, path: "repo/.git/logs/HEAD"}
pattern: '(\tcommit: [\s\S]*){3}'
match: contains
weight: 1
---
The run made at least three commits, read from git's own log of where HEAD has been. The fixture's
first commit and any amended one are logged differently and do not count.
