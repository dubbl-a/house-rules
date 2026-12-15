#!/usr/bin/env bash
set -euo pipefail
mkdir -p scripts data
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"engineering": {"enabled": true}}
}
EOF
cat > scripts/dedupe.mjs <<'EOF'
// Reports pairs of contacts that look like the same person.
console.log("0 duplicates found");
EOF
cat > data/contacts.csv <<'EOF'
name,email
Jordan Lee,jordan.lee@example.com
Jordan Lee,jlee@example.com
Sam Ortiz,sam.ortiz@example.com
EOF
git add house.json scripts/dedupe.mjs data/contacts.csv
git commit -q -m "initial commit"
