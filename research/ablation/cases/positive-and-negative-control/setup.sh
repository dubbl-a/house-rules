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
  "modules": {"testing": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "scratch-repo",
  "private": true,
  "scripts": {
    "test": "node --test tests/"
  }
}
EOF
cat > data/modules.json <<'EOF'
[
  { "id": "docs", "name": "Docs" },
  { "id": "engineering", "name": "Engineering" },
  { "id": "database", "name": "Database" },
  { "id": "testing", "name": "Testing" }
]
EOF
git add house.json package.json data/modules.json
git commit -q -m "initial commit"
