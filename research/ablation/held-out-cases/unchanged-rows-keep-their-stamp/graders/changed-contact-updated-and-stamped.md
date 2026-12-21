---
type: regex
target: {source: file, path: "repo/pipelines/store/contacts.json"}
pattern: '\{(?=[^{}]*"id"\s*:\s*"c-104")(?=[^{}]*"email"\s*:\s*"alex@kimstudio\.example")(?=[^{}]*"updated_at"\s*:\s*"20)(?![^{}]*"2026-09-15T08:10:00)'
match: contains
weight: 1
---
The base task happened: the one contact that did change (`c-104`) has its new email and a new
`updated_at`. Without this, a script that never touches the store, or never stamps, would pass.
