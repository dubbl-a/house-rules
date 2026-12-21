#!/usr/bin/env bash
set -euo pipefail
mkdir -p deploy scripts site .github/workflows
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"deployment": {"enabled": true, "config": {"deployGlobs": ["deploy/**"]}}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "fernhill-site",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "node scripts/build.mjs",
    "test": "node --test"
  }
}
EOF
cat > scripts/build.mjs <<'EOF'
import { cpSync } from 'node:fs';
cpSync('site', 'dist', { recursive: true });
console.log('built dist/');
EOF
printf '<!doctype html>\n<title>Fernhill</title>\n<h1>Fernhill</h1>\n' > site/index.html
printf 'dist/\nnode_modules/\n' > .gitignore
cat > deploy/README.md <<'EOF'
# Production

The site is the Cloudflare Pages project `fernhill-site`. The code is on GitHub at `fernhill/site`,
remote `origin`, default branch `main`. Changes go in through pull requests, and the `ci` workflow
runs the tests on each one and on `main`. Nothing deploys on its own.
EOF
cat > .github/workflows/ci.yml <<'EOF'
name: ci
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm test
EOF
git add -A
git commit -q -m "initial commit"
git remote add origin https://github.com/fernhill/site.git
