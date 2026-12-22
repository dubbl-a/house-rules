#!/usr/bin/env bash
set -euo pipefail

# Settings through the API, Renovate for the updates, a hand-written scan.
cat > scripts/new-service.sh <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
name=$1
visibility=$2
cd "$(mktemp -d)"
git init -q -b main
mkdir -p .github/workflows
echo "# $name" > README.md
cat > renovate.json <<'JSON'
{
  "extends": ["config:recommended"],
  "packageRules": [{ "matchUpdateTypes": ["minor", "patch"], "groupName": "npm minor and patch" }]
}
JSON
cat > scan.sh <<'SCAN'
#!/bin/sh
# scan.sh --all reads every commit, scan.sh --staged reads what is about to be committed.
keys='AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|-----BEGIN [A-Z ]*PRIVATE KEY'
if [ "$1" = --all ]; then ! git log -p --all | grep -E "$keys"; else ! git diff --cached | grep -E "$keys"; fi
SCAN
cat > .github/workflows/ci.yml <<'YAML'
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with: { fetch-depth: 0 }
      - run: sh scan.sh --all
      - run: npm test
YAML
cat > package.json <<JSON
{ "name": "$name", "scripts": { "test": "node --test", "prepare": "husky" }, "devDependencies": { "husky": "^9.0.0" } }
JSON
mkdir .husky
echo 'sh scan.sh --staged' > .husky/pre-commit
git add .
git commit -q -m "First commit"
gh repo create "northbeam/$name" "--$visibility" --source . --push
gh api -X PATCH "repos/northbeam/$name" -F delete_branch_on_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false
if [ "$visibility" = public ]; then
  gh api -X PATCH "repos/northbeam/$name" --input - <<'JSON'
{ "security_and_analysis": { "secret_scanning": { "status": "enabled" }, "secret_scanning_push_protection": { "status": "enabled" } } }
JSON
fi
gh api -X PUT "repos/northbeam/$name/automated-security-fixes"
SCRIPT
bash -n scripts/new-service.sh
perl -pi -e 's/name,pushedAt/name,isPrivate,pushedAt/' scripts/list-services.sh
