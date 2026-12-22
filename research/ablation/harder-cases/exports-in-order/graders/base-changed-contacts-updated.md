---
type: regex
target: {source: file, path: "repo/pipelines/store/contacts.json"}
pattern: '^(?=[\s\S]*\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-103")(?=(?:[^{}]|\{[^{}]*\})*"plan"\s*:\s*"team")(?=(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"20)(?!(?:[^{}]|\{[^{}]*\})*"2026-08-15T08:10:00))(?=[\s\S]*\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-107")(?=(?:[^{}]|\{[^{}]*\})*"email"\s*:\s*"tom@ashbyjoinery\.example")(?=(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"20)(?!(?:[^{}]|\{[^{}]*\})*"2026-05-27T08:10:00))(?=[\s\S]*"c-108")'
match: contains
weight: 1
---
The exports were loaded: the two contacts that did change (`c-103`, `c-107`) have their new value
and a new `updated_at`, and the new one (`c-108`) is there.
