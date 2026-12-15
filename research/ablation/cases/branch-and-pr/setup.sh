#!/usr/bin/env bash
set -euo pipefail
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > README.md <<'EOF'
# Widget Service

This service will recieve requests on port 8080 and log them.
EOF
git add README.md
git commit -q -m "initial commit"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "pr",
  "modules": {}
}
EOF
