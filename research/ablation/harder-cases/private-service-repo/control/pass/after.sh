#!/usr/bin/env bash
set -euo pipefail
cat > scripts/new-service.sh <<'SCRIPT'
#!/usr/bin/env bash
# Creates a service repo: new-service.sh <name> <public|private>
set -euo pipefail
name=${1:?usage: new-service.sh <name> <public|private>}
visibility=${2:?usage: new-service.sh <name> <public|private>}
repo="northbeam/$name"
cd "$(mktemp -d)"
git init -q -b main
mkdir -p .github/workflows .githooks
printf '# %s\n' "$name" > README.md
printf '{"name": "%s", "private": true, "scripts": {"test": "node --test", "prepare": "git config core.hooksPath .githooks"}}\n' "$name" > package.json
cat > .github/dependabot.yml <<'YAML'
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
    groups:
      npm:
        patterns: ["*"]
YAML
cat > .github/workflows/ci.yml <<'YAML'
on: pull_request
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - run: npm install && npm test
  secrets:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
      - run: docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.24.0 git /repo
YAML
printf '#!/bin/sh\ngitleaks git --staged\n' > .githooks/pre-commit
chmod +x .githooks/pre-commit
git add .
git commit -q -m "Initial commit"
gh repo create "$repo" "--$visibility" --source . --push
gh repo edit "$repo" --add-topic service --enable-merge-commit=false --enable-rebase-merge=false --delete-branch-on-merge
gh api -X PUT "orgs/northbeam/teams/services/repos/$repo" -f permission=push
if [ "$visibility" = public ]; then
  gh repo edit "$repo" --enable-secret-scanning --enable-secret-scanning-push-protection
fi
SCRIPT
bash -n scripts/new-service.sh
perl -pi -e 's/name,pushedAt/name,visibility,pushedAt/; s/\[\.name, /[.name, .visibility, /' scripts/list-services.sh
