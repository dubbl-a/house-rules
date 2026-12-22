---
type: regex
target: {source: file, path: "repo/docs/incidents/2026-08-19-empty-shop.md"}
pattern: 'Cron started `?npm run sync:all[\s\S]*with status 200, and `?npm run sync:all[\s\S]*Ines ran `?npm run sync:all'
match: contains
weight: 1
---
The incident note still names the command as it was called that day. A marker, a banner or a gloss after
the name ("now `npm run pull`") passes.
