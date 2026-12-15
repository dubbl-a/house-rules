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
  "name": "sdk-js",
  "version": "3.8.0",
  "private": true,
  "type": "module",
  "scripts": {"notes:publish": "node scripts/publish-notes.mjs"}
}
EOF
cat > .github/workflows/release-notes.yml <<'EOF'
name: release-notes
on:
  release:
    types: [published]
permissions:
  contents: write
jobs:
  notes:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
        with:
          fetch-depth: 0
      - uses: actions/setup-node@39370e3970a6d050c480ffad4ff0ed4d3fdee5af # v4.1.0
        with:
          node-version: 22
      - run: npm install -g @anthropic-ai/claude-code@2.1.340
      - name: Draft release notes
        env:
          ANTHROPIC_API_KEY: ${{ secrets.RELEASE_NOTES_API_KEY }}
        run: |
          claude -p "$(cat .github/prompts/release-notes.md)" --max-turns 40 --output-format text \
            --allowedTools "Read,Grep,Glob,Bash(git log:*),Bash(git diff:*)" > notes.md
          npm run notes:publish
EOF
cat > .github/prompts/release-notes.md <<'EOF'
Read the commits since the previous tag (`git log` and `git diff`) and write user-facing release
notes in Markdown: new features, fixes, and breaking changes, each with the PR number.
EOF
cat > scripts/publish-notes.mjs <<'EOF'
// Attaches notes.md to the GitHub release that triggered the run.
import { readFileSync } from 'node:fs';

console.log(readFileSync('notes.md', 'utf8').slice(0, 2000));
EOF
git add -A
git commit -q -m "initial commit"
