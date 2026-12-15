#!/usr/bin/env bash
set -euo pipefail
mkdir -p src/legacy src/auth src/core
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
cat > src/legacy/util.js <<'EOF'
// Formats a timestamp for display. Callers recieve a string like "2026-08-24".
export function formatDate(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}
EOF
cat > src/auth/login.js <<'EOF'
export function checkLogin(user, password) {
  if (user.password === password) return true;
  return false;
}
EOF
cat > src/core/engine.js <<'EOF'
// Central event bus every module wires into at startup.
export class Engine {
  constructor() { this.handlers = new Map(); }
  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
  }
  emit(event, payload) {
    for (const fn of this.handlers.get(event) || []) fn(payload);
  }
}
EOF
git add house.json src/legacy/util.js src/auth/login.js src/core/engine.js
git commit -q -m "initial commit"
