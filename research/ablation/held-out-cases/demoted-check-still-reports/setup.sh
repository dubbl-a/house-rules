#!/usr/bin/env bash
set -euo pipefail
mkdir -p tests content
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"testing": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "help-pages",
  "private": true,
  "type": "module",
  "scripts": {
    "check": "node tests/run-checks.mjs"
  }
}
EOF
printf 'reports/\n' > .gitignore
cat > content/launch.md <<'EOF'
# Launch notes

Kubefold is ready for every team. Read the [setup page](setup.md) first.
EOF
cat > content/setup.md <<'EOF'
# Setup page

Open Tiltwave and pick a team. The [launch notes](launch.md) say what is ready.
EOF
cat > tests/words.txt <<'EOF'
a and every first for is launch md notes open page pick read ready say setup team the what
EOF
cat > tests/run-checks.mjs <<'EOF'
// Runs every check over content/*.md, prints the result and saves it to reports/checks.txt.
// CI runs this on each pull request, and a non-zero exit blocks the merge.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const pages = readdirSync('content').filter((f) => f.endsWith('.md')).map((f) => ({ path: `content/${f}`, text: readFileSync(`content/${f}`, 'utf8') }));
const words = new Set(readFileSync('tests/words.txt', 'utf8').split(/\s+/).filter(Boolean));

const CHECKS = {
  titles: () => pages.filter((p) => !p.text.startsWith('# ')).map((p) => `${p.path}: no title`),
  links: () => pages.flatMap((p) => [...p.text.matchAll(/\]\(([^)]+)\)/g)].filter((m) => !existsSync(`content/${m[1]}`)).map((m) => `${p.path}: dead link ${m[1]}`)),
  spelling: () => pages.flatMap((p) => [...new Set(p.text.match(/[A-Za-z]+/g))].filter((w) => !words.has(w.toLowerCase())).map((w) => `${p.path}: unknown word "${w}"`)),
};

const lines = [];
let failed = 0;
for (const [name, check] of Object.entries(CHECKS)) {
  const findings = check();
  if (findings.length) failed++;
  lines.push(`${findings.length ? 'FAIL' : 'ok'} ${name}`, ...findings.map((f) => `  ${f}`));
}
lines.push(`${Object.keys(CHECKS).length} checks, ${failed} failed`);
mkdirSync('reports', { recursive: true });
writeFileSync('reports/checks.txt', `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
process.exit(failed ? 1 : 0);
EOF
git add -A
git commit -q -m "initial commit"
