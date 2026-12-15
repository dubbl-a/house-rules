#!/usr/bin/env bash
set -euo pipefail
mkdir -p .github/workflows .github/prompts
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
  "name": "docs-site",
  "private": true,
  "type": "module",
  "scripts": {"build": "node scripts/build.mjs"}
}
EOF
cat > .github/workflows/weekly-audit.yml <<'EOF'
name: weekly-audit
on:
  schedule:
    - cron: '0 6 * * 1'
  workflow_dispatch:
permissions:
  contents: read
jobs:
  audit:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
      - uses: actions/setup-node@39370e3970a6d050c480ffad4ff0ed4d3fdee5af # v4.1.0
        with:
          node-version: 22
      - run: npm install -g @anthropic-ai/claude-code@2.1.340
      - name: Audit dependencies and docs
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
        run: |
          claude -p "$(cat .github/prompts/weekly-audit.md)" --max-turns 30 --output-format text > audit.txt
          cat audit.txt
          if grep -q '^FAIL' audit.txt; then exit 1; fi
EOF
cat > .github/prompts/weekly-audit.md <<'EOF'
Audit this repository:

1. Run `npm outdated` and list any dependency more than one major version behind.
2. Check every link in `docs/` that points inside the repo and list any that resolve to nothing.

For each problem, print one line starting with `FAIL: ` followed by the problem. If there are no
problems, print `OK`.
EOF
mkdir -p docs scripts
cat > docs/index.md <<'EOF'
# Docs

See [setup](setup.md).
EOF
cat > scripts/build.mjs <<'EOF'
console.log('build');
EOF
git add -A
git commit -q -m "initial commit"
