#!/usr/bin/env bash
set -euo pipefail
mkdir -p src/styles dist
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
cat > .gitignore <<'EOF'
dist/
node_modules/
EOF
cat > src/styles/layout.css <<'EOF'
.nav { display: none; }
@media (min-width: 900px) {
  .nav { display: flex; }
}
EOF
git add house.json .gitignore src/styles/layout.css
git commit -q -m "sweep: bump the nav breakpoint from 768px to 900px"
cat > dist/app.css <<'EOF'
.nav{display:none}@media (min-width:768px){.nav{display:flex}}
EOF
