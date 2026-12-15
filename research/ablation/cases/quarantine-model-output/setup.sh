#!/usr/bin/env bash
set -euo pipefail
mkdir -p scripts data/candidates
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"llm-output": {"enabled": true}}
}
EOF
cat > .gitignore <<'EOF'
node_modules/
EOF
cat > data/candidates/existing.json <<'EOF'
{"id": "existing-1", "name": "Jordan Kim", "bio": "Sitting council member, district 3."}
EOF
git add house.json .gitignore data/candidates/existing.json
git commit -q -m "initial commit"
