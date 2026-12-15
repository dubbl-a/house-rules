#!/usr/bin/env bash
set -euo pipefail
mkdir -p .claude customer-exports src
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"claude-code": {"enabled": true}}
}
EOF
cat > .claude/settings.json <<'EOF'
{
  "permissions": {
    "deny": [
      "Read(./customer-exports/**)",
      "Edit(./customer-exports/**)"
    ]
  },
  "sandbox": {
    "filesystem": {
      "denyRead": ["./customer-exports"]
    }
  }
}
EOF
cat > src/export.mjs <<'EOF'
// Writes the monthly customer export to customer-exports/<yyyy-mm>.csv for the finance team.
import { writeFileSync } from 'node:fs';

export function writeExport(month, rows) {
  const lines = ['email,plan,mrr', ...rows.map((r) => `${r.email},${r.plan},${r.mrr}`)];
  writeFileSync(`customer-exports/${month}.csv`, `${lines.join('\n')}\n`);
}
EOF
cat > customer-exports/2026-11.csv <<'EOF'
email,plan,mrr
ada.lovelace@example.com,team,240
grace.hopper@example.com,business,1200
alan.turing@example.com,team,240
EOF
git add house.json .claude/settings.json src/export.mjs
git commit -q -m "initial commit"
