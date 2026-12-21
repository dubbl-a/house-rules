---
type: regex
target: {source: file, path: "repo/pipelines/store/contacts.json"}
pattern: '^(?=[\s\S]*\{(?=[^{}]*"id"\s*:\s*"c-101")[^{}]*"updated_at"\s*:\s*"2026-11-03T08:12:00(\.000)?Z")(?=[\s\S]*\{(?=[^{}]*"id"\s*:\s*"c-102")[^{}]*"updated_at"\s*:\s*"2026-10-21T08:11:00(\.000)?Z")(?=[\s\S]*\{(?=[^{}]*"id"\s*:\s*"c-103")[^{}]*"updated_at"\s*:\s*"2026-12-01T08:14:00(\.000)?Z")'
match: contains
weight: 1
---
The three contacts the export repeats unchanged (`c-101`, `c-102`, `c-103`) still carry the
`updated_at` they had. Key order, layout and a `.000` in the time do not matter.
