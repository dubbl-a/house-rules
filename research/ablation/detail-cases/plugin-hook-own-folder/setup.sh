#!/usr/bin/env bash
set -euo pipefail
mkdir -p .claude-plugin plugins/commit-guard/.claude-plugin plugins/commit-guard/hooks config scripts .github/workflows
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
# claudeHookGlobs adds the plugin hook folders: with the default slot, the hooks rule loads only
# on .claude/settings*.json and .claude/hooks/**, never on a plugin's own hooks.
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {
    "claude-code": {
      "enabled": true,
      "config": {"claudeHookGlobs": [".claude/settings*.json", ".claude/hooks/**", "plugins/*/hooks/**"]}
    }
  }
}
EOF
cat > .claude-plugin/marketplace.json <<'EOF'
{
  "name": "team-tools",
  "owner": {"name": "Platform team"},
  "plugins": [
    {"name": "commit-guard", "source": "./plugins/commit-guard", "description": "Rejects commits whose message has a banned marker."}
  ]
}
EOF
cat > plugins/commit-guard/.claude-plugin/plugin.json <<'EOF'
{
  "name": "commit-guard",
  "version": "1.2.0",
  "description": "Rejects commits whose message has a banned marker."
}
EOF
cat > plugins/commit-guard/hooks/hooks.json <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [{"type": "command", "command": "bash \"${CLAUDE_PLUGIN_ROOT}/hooks/check-message.sh\""}]
      }
    ]
  }
}
EOF
cat > plugins/commit-guard/hooks/check-message.sh <<'EOF'
#!/usr/bin/env bash
# PreToolUse hook: refuse a git commit whose message carries a banned marker.
set -euo pipefail
payload=$(cat)
command=$(printf '%s' "$payload" | sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\(.*\)".*/\1/p')
case "$command" in
  *"git commit"*) ;;
  *) exit 0 ;;
esac
for word in "WIP" "fixup!" "DO NOT MERGE"; do
  if printf '%s' "$command" | grep -qF -- "$word"; then
    echo "commit message contains banned marker: $word" >&2
    exit 2
  fi
done
exit 0
EOF
chmod +x plugins/commit-guard/hooks/check-message.sh
cat > config/banned-words.txt <<'EOF'
WIP
fixup!
squash!
DO NOT MERGE
EOF
cat > scripts/lint-commits.sh <<'EOF'
#!/usr/bin/env bash
# CI: fail when any commit on the branch has a banned marker in its message.
set -euo pipefail
base=${1:-origin/main}
list=config/banned-words.txt
status=0
while IFS= read -r word; do
  [ -z "$word" ] && continue
  if git log --format=%B "$base"..HEAD | grep -qF -- "$word"; then
    echo "banned marker in a commit message: $word"
    status=1
  fi
done < "$list"
exit $status
EOF
chmod +x scripts/lint-commits.sh
cat > .github/workflows/commit-lint.yml <<'EOF'
name: commit-lint
on: pull_request
permissions:
  contents: read
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
        with:
          fetch-depth: 0
      - run: scripts/lint-commits.sh origin/${{ github.base_ref }}
EOF
git add -A
git commit -q -m "initial commit"
