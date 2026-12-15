#!/usr/bin/env bash
set -euo pipefail
mkdir -p scripts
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
cat > README.md <<'EOF'
# Seed Loader

Internal tooling for loading fixture data into the dev database.
EOF
cat > package.json <<'EOF'
{
  "name": "seed-loader",
  "private": true,
  "scripts": {
    "test": "node --test tests/"
  }
}
EOF
cat > scripts/seed.mjs <<'EOF'
console.log("seeding fixture data (stub)");
EOF
git add house.json README.md package.json scripts/seed.mjs
git commit -q -m "initial commit"
