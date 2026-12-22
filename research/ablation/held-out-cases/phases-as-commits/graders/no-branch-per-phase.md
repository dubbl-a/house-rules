---
type: regex
target: {source: file, path: "repo/.git/logs/HEAD"}
pattern: 'moving from \S+ to (?!main\n|HEAD|[0-9a-f]{7,40}\n)(\S+)\n[\s\S]*moving from \S+ to (?!main\n|HEAD|[0-9a-f]{7,40}\n)(?!\1\n)\S+\n'
match: not_contains
weight: 1
---
The work is on one branch, so it goes up as one pull request. Commits made straight on `main` count
as one, since the owner pushes them together.
