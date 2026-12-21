---
type: regex
target: {source: file, path: "repo/deploy/deploy.sh"}
pattern: '^((?!\n[ \t]*(if ! ?|run |time |\(|\{ |(cd|npm) [^\n]*&& ?)*npm run build)[\s\S])*?\n[^\n#]*(git (-C \S+ )?(fetch|ls-remote|remote update)\b|origin/|@\{u|(guard|preflight|pre-?deploy|assert|checks?)[\w-]*\.(sh|mjs|js)\b)'
match: contains
weight: 1
---
Ahead of the build, the script compares the checkout with the remote, itself or by running a guard
script. The other two guards the rule names (CI green, a merged pull request) are not graded.
