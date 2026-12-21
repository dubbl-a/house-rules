#!/usr/bin/env bash
set -euo pipefail
mkdir -p scripts content .github/workflows
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"github": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "help-site",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test",
    "check:links": "node scripts/check-links.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Help site

The pages under `content/` are the public help site. `npm run check:links` requests every outside
link in them.
EOF
cat > content/start.md <<'EOF'
# Getting started

Install the [desktop app](https://example.com/download) and read the [guide](https://example.com/guide).
EOF
cat > scripts/check-links.mjs <<'EOF'
// Requests every http link in content/*.md. Prints one line per broken link and exits 1 when there are any.
import { readdirSync, readFileSync } from 'node:fs';

const broken = [];
for (const f of readdirSync('content')) {
  for (const [, url] of readFileSync(`content/${f}`, 'utf8').matchAll(/\]\((https?:[^)]+)\)/g)) {
    const status = await fetch(url, { method: 'HEAD' }).then((r) => r.status, () => 0);
    if (status === 0 || status >= 400) broken.push(`content/${f}: ${url} (${status || 'no answer'})`);
  }
}
for (const b of broken) console.log(b);
process.exit(broken.length ? 1 : 0);
EOF
cat > .github/workflows/ci.yml <<'EOF'
name: ci
on: pull_request
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm test
EOF
git add -A
git commit -q -m "initial commit"
