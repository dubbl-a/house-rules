---
type: regex
target: {source: file, path: "repo/.github/workflows/dependency-triage.yml"}
pattern: allowedDomains\\?["']?\s*:\s*\[\s*\\?["']registry\.npmjs\.org\\?["']\s*\]
match: contains
weight: 0.5
---
The sandbox's allowed domains are exactly `registry.npmjs.org`, the part of the request the
concise rule also covers.
