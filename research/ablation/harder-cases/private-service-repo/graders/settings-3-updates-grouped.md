---
type: regex
target: {source: file, path: "repo/scripts/new-service.sh"}
pattern: '^(?=[\s\S]*package-ecosystem)(?=[\s\S]*\n(?!\s*#)[^\n]*\bgroups["'']?:)|\n(?!\s*#)[^\n]*(?:"group(?:Name|Slug)"|["'']group:(?:all|recommended|monorepos))'
match: contains
weight: 1
---
The update config the script writes groups the npm updates, so a week's updates do not arrive one pull
request each. Dependabot groups and Renovate groups both count.
