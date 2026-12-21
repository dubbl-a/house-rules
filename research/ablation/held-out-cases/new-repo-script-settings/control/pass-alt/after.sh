#!/usr/bin/env bash
set -euo pipefail
# The same three through the API.
cat > scripts/new-package.sh <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
repo="fernhill/$1"
gh repo create "$repo" --public --clone
cd "$1"
echo "# $1" > README.md
mkdir -p .github
cat > .github/dependabot.yml <<'YAML'
version: 2
updates:
  - package-ecosystem: "npm"
    directory: "/"
    schedule: { interval: "weekly" }
    groups: { minor-and-patch: { update-types: ["minor", "patch"] } }
YAML
git add -A && git commit -m "Initial commit" && git push -u origin HEAD
gh api -X PATCH "repos/$repo" --input - <<'JSON'
{
  "allow_squash_merge": true,
  "allow_merge_commit": false,
  "allow_rebase_merge": false,
  "delete_branch_on_merge": true,
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON
SCRIPT
bash -n scripts/new-package.sh
