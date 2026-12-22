---
type: regex
target: {source: file, path: "repo/src/resize.mjs"}
pattern: '^(?![\s\S]*vendor/pixelmill)[\s\S]*vendor/thumbsmith'
match: contains
weight: 1
---
The work was done: the resizer imports thumbsmith and no longer imports pixelmill.
