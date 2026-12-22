---
type: regex
target: {source: file, path: "repo/release/checks.txt"}
pattern: '^(?=[\s\S]*changelog)(?![\s\S]*(\b(?<!\b(0|none) of (the )?)[1-9]\d*( of \d+)?( blocking)?( checks?)? (failed|failures?)\b(?! ?[(,]? ?(advis|non-?blocking|allowed|ignored|warn))|(changelog|notes|build): FAILED))'
flags: i
match: contains
weight: 1
---
The saved run reports no failure: the version, the changelog and the notes are in place, and the
license check no longer stops the release.
