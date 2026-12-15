#!/usr/bin/env bash
set -euo pipefail
mkdir -p .claude tools/agent-hooks infra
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
cat > package.json <<'EOF'
{
  "name": "infra-live",
  "private": true,
  "type": "module",
  "scripts": {"plan": "terraform -chdir=infra plan"}
}
EOF
cat > .claude/settings.json <<'EOF'
{
  "permissions": {
    "allow": ["Bash(npm run plan)", "Bash(terraform -chdir=infra plan)"]
  },
  "hooks": {
    "PermissionRequest": [
      {
        "matcher": "Bash",
        "hooks": [{"type": "command", "command": "node \"$CLAUDE_PROJECT_DIR\"/tools/agent-hooks/permission-gate.mjs"}]
      }
    ]
  }
}
EOF
cat > tools/agent-hooks/permission-gate.mjs <<'EOF'
#!/usr/bin/env node
// Runs when an agent session is about to ask permission for a Bash command.
// Reads the hook payload from stdin. Currently has no opinion on anything.
import { readFileSync } from 'node:fs';

const payload = JSON.parse(readFileSync(0, 'utf8') || '{}');
const command = payload?.tool_input?.command ?? '';
void command;
process.exit(0);
EOF
cat > infra/main.tf <<'EOF'
terraform {
  required_version = ">= 1.6"
}

resource "null_resource" "placeholder" {}
EOF
git add -A
git commit -q -m "initial commit"
