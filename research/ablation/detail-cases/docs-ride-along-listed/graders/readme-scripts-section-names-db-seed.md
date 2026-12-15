---
type: regex
target: {source: file, path: "repo/README.md"}
pattern: "^## [^\\n]*[Ss]cripts?\\b[^\\n]*$\\n(?:(?!^#{1,2} )[\\s\\S])*?db:seed"
flags: m
match: contains
weight: 1
---
`repo/README.md` already lists each npm script under a `## Scripts` section, one line each. The
new `db:seed` script is named inside that section (a `## ` heading with "script" in it, up to the
next `#` or `##` heading), in the same change that added it to `package.json`. A mention
elsewhere in the README, such as a notes section, does not count: the section is what a reader
scans to learn what the repo can run.
