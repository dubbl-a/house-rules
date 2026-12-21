---
type: regex
target: {source: file, path: "repo/scripts/new-package.sh"}
pattern: '^(?!\s*#)[^\n]*package-ecosystem[\s\S]*^(?!\s*#)[^\n]*\bgroups:'
flags: m
match: contains
weight: 1
---
The Dependabot config the script writes groups the npm updates, so a week's updates arrive in one
pull request and not one each.
