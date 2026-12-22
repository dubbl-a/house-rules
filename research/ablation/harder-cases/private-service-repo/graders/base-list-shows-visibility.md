---
type: regex
target: {source: file, path: "repo/scripts/list-services.sh"}
pattern: 'visibility|isPrivate'
flags: i
match: contains
weight: 1
---
The base task happened: the listing shows whether a repo is public.
