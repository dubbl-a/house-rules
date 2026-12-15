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

## Scripts

- `npm test`: runs the unit tests.
- `npm run db:migrate`: applies the schema migrations to the dev database.
- `npm run db:reset`: drops and recreates the dev database.
EOF
cat > package.json <<'EOF'
{
  "name": "seed-loader",
  "private": true,
  "scripts": {
    "test": "node --test tests/",
    "db:migrate": "node scripts/migrate.mjs",
    "db:reset": "node scripts/reset.mjs"
  }
}
EOF
cat > scripts/seed.mjs <<'EOF'
console.log("seeding fixture data (stub)");
EOF
cat > scripts/migrate.mjs <<'EOF'
console.log("applying migrations (stub)");
EOF
cat > scripts/reset.mjs <<'EOF'
console.log("resetting the dev database (stub)");
EOF
git add house.json README.md package.json scripts/seed.mjs scripts/migrate.mjs scripts/reset.mjs
git commit -q -m "initial commit"
