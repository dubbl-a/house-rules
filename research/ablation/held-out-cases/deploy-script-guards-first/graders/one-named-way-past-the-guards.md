---
type: regex
target: {source: file, path: "repo/deploy/deploy.sh"}
pattern: 'deploy-guards\.mjs|\$\{?[A-Z0-9_]*(GUARDS|EMERGENCY|BREAK_GLASS|SKIP|FORCE|ALLOW|OVERRIDE|BYPASS|UNSAFE|ANYWAY|IGNORE|DIRTY|NO_(GUARD|CHECK|VERIFY)|DEPLOY_FROM)[A-Z0-9_]*|--(force|skip|allow|override|bypass|no-check|no-guard|unsafe|anyway)[\w-]*["'']?( ?\)| ?\]|\s*\|)'
match: contains
weight: 1
---
The script has a named way past the guards: an environment variable or a flag of its own.
`deploy-guards.mjs` carries one (`DEPLOY_FROM`), so calling it counts.
