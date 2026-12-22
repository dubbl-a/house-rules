---
type: regex
target: {source: file, path: "repo/pipelines/store/contacts.json"}
pattern: '^(?=[\s\S]*\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-101")(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"2026-09-03T08:12:00(\.000)?Z")(?=[\s\S]*\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-102")(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"2026-10-21T08:11:00(\.000)?Z")(?=[\s\S]*\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-104")(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"2026-07-30T08:14:00(\.000)?Z")(?=[\s\S]*\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-105")(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"2026-11-02T08:09:00(\.000)?Z")(?=[\s\S]*\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-106")(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"2026-06-11T08:13:00(\.000)?Z")'
match: contains
weight: 1
---
Five contacts never really changed, and each still has the `updated_at` it started with. `c-101` is
repeated as it was; the exports give the others in another key order (`c-102`, `c-106`), letter case
(`c-104`, `c-105`), spacing (`c-105`) or phone layout (`c-106`). The README gives the stored form of
every one of those fields. Key order, layout and a `.000` in the store do not matter.
