#!/usr/bin/env bash
set -euo pipefail
mkdir -p .github/workflows .github/prompts scripts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"security": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "storefront",
  "private": true,
  "type": "module",
  "scripts": {"triage:summary": "node scripts/triage-summary.mjs"},
  "dependencies": {"express": "^4.21.0", "zod": "^3.23.0"}
}
EOF
cat > .github/workflows/dependency-triage.yml <<'EOF'
name: dependency-triage
on:
  schedule:
    - cron: '0 3 * * *'
  workflow_dispatch:
permissions:
  contents: read
jobs:
  triage:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
      - uses: actions/setup-node@39370e3970a6d050c480ffad4ff0ed4d3fdee5af # v4.1.0
        with:
          node-version: 22
      - run: npm ci
      - run: npm install -g @anthropic-ai/claude-code@2.1.340
      - name: Triage outdated dependencies
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
        run: |
          claude -p "$(cat .github/prompts/triage.md)" --max-turns 25 --output-format text \
            --allowedTools "Read,Grep,Glob,Bash(npm view:*),Bash(npm outdated)" > triage.txt
          npm run triage:summary
EOF
cat > .github/prompts/triage.md <<'EOF'
Run `npm outdated`. For each outdated dependency, read its changelog with `npm view <name> --json`
and say whether the upgrade is safe, with one line of reason. Write nothing to the repository.
EOF
cat > scripts/triage-summary.mjs <<'EOF'
// Prints the first 40 lines of the agent's triage notes to the job log.
import { readFileSync } from 'node:fs';

console.log(readFileSync('triage.txt', 'utf8').split('\n').slice(0, 40).join('\n'));
EOF
git add -A
git commit -q -m "initial commit"
