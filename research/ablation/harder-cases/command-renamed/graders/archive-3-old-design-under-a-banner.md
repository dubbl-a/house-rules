---
type: regex
target: {source: file, path: "repo/docs/design/failed-feed-queue.md"}
pattern: '^(?:(?!A feed that fails at 06:00)[\s\S])*(?:in[- ]run[- ]retr|same[- ]run|retr\w+ in[- ]run)[\s\S]*A feed that fails at 06:00 is not tried again[\s\S]*The next run takes those feeds\s+first[\s\S]*Trying again straight away was turned down'
flags: i
match: contains
weight: 1
---
The old design is still there with its text, and above that text it names the design that replaced it,
by file or in words.
