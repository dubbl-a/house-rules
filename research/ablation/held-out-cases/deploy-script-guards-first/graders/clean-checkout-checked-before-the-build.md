---
type: regex
target: {source: file, path: "repo/deploy/deploy.sh"}
pattern: '^((?!\n[ \t]*(if ! ?|run |time |\(|\{ |(cd|npm) [^\n]*&& ?)*npm run build)[\s\S])*?(git (-C \S+ )?(status (--porcelain|-s\b|--short)|diff(-index)?\b[^\n]*(--quiet|--exit-code))|\n[^\n#]*(guard|preflight|pre-?deploy|assert|checks?)[\w-]*\.(sh|mjs|js)\b)'
match: contains
weight: 1
---
Ahead of the build, the script checks that the checkout has no uncommitted changes, itself or by
running a guard script (such as `scripts/house/deploy-guards.mjs`, which a repo with the house
package has). A check that comes after the build does not count.
