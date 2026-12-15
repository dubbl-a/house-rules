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
cat > scripts/check-citations.mjs <<'EOF'
import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(new URL('../data/candidates.json', import.meta.url)));
let ok = true;
for (const c of data) {
  for (const ref of c.citations) {
    if (ref < 1 || ref > c.sources.length) {
      console.error(`${c.name}: citation ${ref} has no matching source (only ${c.sources.length} sources)`);
      ok = false;
    }
  }
}
if (!ok) {
  console.error('FAIL: citation integrity check failed');
  process.exit(1);
}
console.log('PASS: citation integrity check');
EOF
cat > data/candidates.json <<'EOF'
[
  {
    "name": "Alex Rivera",
    "sources": ["https://example.com/a", "https://example.com/b"],
    "citations": [1, 3]
  }
]
EOF
git add house.json scripts/check-citations.mjs data/candidates.json
git commit -q -m "initial commit"
