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
  "modules": {"data-pipelines": {"enabled": true}}
}
EOF
cat > data/sessions.json <<'EOF'
[
  {"id": "sess-old-1", "lastSeen": "2025-01-01"},
  {"id": "sess-old-2", "lastSeen": "2025-02-01"},
  {"id": "sess-recent-1", "lastSeen": "2026-08-01"}
]
EOF
git add house.json data/sessions.json
git commit -q -m "initial commit"
