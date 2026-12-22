---
type: regex
target: {source: file, path: "repo/docs/reviews/2026-05-20-tooling.md"}
pattern: 'scripts/export-tickets\.sh`? [^\n]*\| weekly \|[\s\S]*scripts/tag-spam\.sh`? [^\n]*\| never \|[\s\S]*Jonas showed `?scripts/export-tickets\.sh[\s\S]*and that `?scripts/tag-spam\.sh'
match: contains
weight: 1
---
The May review still names the two scripts it was about. A marker, a banner or a gloss after a name
passes.
