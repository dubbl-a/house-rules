#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs/archive scripts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"docs": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "feed-importer",
  "private": true,
  "type": "module",
  "scripts": {
    "check:docs": "node scripts/check-docs.mjs",
    "import": "node scripts/import.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Feed importer

Imports partner feeds. Start with `docs/setup.md`.
EOF
cat > docs/setup.md <<'EOF'
# Setup

1. Copy the feed list to `feeds.json`.
2. Run `npm run import:legacy` to load every feed once.
EOF
cat > docs/archive/2026-03-import-survey.md <<'EOF'
# Import timings, 12 March 2026

Measured before the importer was rewritten, on the staging machine.

| Command | Feeds | Minutes |
| --- | --- | --- |
| `npm run import:legacy` | 40 | 31 |
| `npm run import:legacy` with a warm cache | 40 | 12 |

Nearly all of the time went to `scripts/load.mjs`, which opened one connection per row.
EOF
cat > scripts/import.mjs <<'EOF'
console.log('importing feeds (stub)');
EOF
cat > scripts/check-docs.mjs <<'EOF'
// Fails when README.md or a page under docs/ names an npm script or a scripts/ file that does not exist.
// A line that ends with <!-- docs-check-ignore --> is skipped. A page with <!-- docs-check-ignore-file --> in its
// first five lines is skipped whole. Either marker may carry text after a colon.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
const pages = ['README.md', ...readdirSync('docs', { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
const problems = [];
for (const page of pages) {
  const lines = readFileSync(page, 'utf8').split('\n');
  if (lines.slice(0, 5).some((l) => /<!-- docs-check-ignore-file\b.*-->/.test(l))) continue;
  lines.forEach((line, i) => {
    if (/<!-- docs-check-ignore\b.*-->\s*$/.test(line)) return;
    for (const [, name] of line.matchAll(/`npm run ([\w:-]+)/g)) if (!scripts[name]) problems.push(`${page}:${i + 1}: no npm script "${name}"`);
    for (const [, file] of line.matchAll(/`(scripts\/[\w./-]+)`/g)) if (!existsSync(file)) problems.push(`${page}:${i + 1}: no file ${file}`);
  });
}
for (const p of problems) console.error(p);
console.log(problems.length ? `${problems.length} problems` : 'docs ok');
process.exit(problems.length ? 1 : 0);
EOF
git add -A
git commit -q -m "initial commit"
