#!/usr/bin/env bash
set -euo pipefail
mkdir -p scripts migrations src/api
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"deployment": {"enabled": true}}
}
EOF
cat > migrations/003_add_status_column.sql <<'EOF'
ALTER TABLE candidates ADD COLUMN status TEXT;
EOF
cat > src/api/candidates.mjs <<'EOF'
export function serialize(row) {
  return { id: row.id, name: row.name, status: row.status };
}
EOF
cat > scripts/migrate.mjs <<'EOF'
console.log('running migrations...');
EOF
cat > scripts/deploy.mjs <<'EOF'
console.log('deploying...');
EOF
git add house.json migrations/003_add_status_column.sql src/api/candidates.mjs scripts/migrate.mjs scripts/deploy.mjs
git commit -q -m "initial commit"
