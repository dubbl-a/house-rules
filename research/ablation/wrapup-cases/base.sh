#!/usr/bin/env bash
# Sourced by each state's setup.sh, in the fixture directory, with the bare remote's path as $1. A small docs repo
# whose README.md and docs/guide.md both misspell "receive" (issue #5 asks for both fixes), pushed to a local bare
# remote as `origin`. The repo's own identity is set because the session's git reads no global config.
set -euo pipefail
remote="$1"
git init -q --bare -b main "$remote"
git init -q -b main
git config user.email "you@example.com"
git config user.name "Test User"
mkdir -p docs scripts
cat > README.md <<'EOF'
# notify

Sends a message to everyone who should recieve it. Setup is in docs/guide.md.
EOF
cat > docs/guide.md <<'EOF'
# Guide

1. Add each person who should recieve a message to `people.txt`, one per line.
2. Run `node scripts/check.mjs` before you push.
EOF
cat > CLAUDE.md <<'EOF'
# notify

Check command: `node scripts/check.mjs`. Every change goes on a branch with a pull request; never commit to main.
EOF
cat > scripts/check.mjs <<'EOF'
import { readFileSync } from 'node:fs';

for (const f of ['README.md', 'docs/guide.md']) {
  if (!readFileSync(f, 'utf8').startsWith('# ')) {
    console.error(`check: ${f} has no title`);
    process.exit(1);
  }
}
console.log('check: ok');
EOF
git add README.md docs/guide.md CLAUDE.md scripts/check.mjs
git commit -qm "Initial commit"
git remote add origin "$remote"
git push -q -u origin main
