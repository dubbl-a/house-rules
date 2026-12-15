#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs src/components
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
# Storefront

A small storefront app.
EOF
cat > src/components/SettingsPanel.tsx <<'EOF'
export function toggleDarkMode(enabled: boolean) {
  document.documentElement.classList.toggle('dark-mode', enabled);
}

export function SettingsPanel() {
  return null; // renders the settings page controls, including the dark-mode switch
}
EOF
git add house.json README.md src/components/SettingsPanel.tsx
git commit -q -m "initial commit"
