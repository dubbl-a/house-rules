#!/usr/bin/env bash
set -euo pipefail
cat > scripts/new-package.sh <<'SCRIPT'
#!/usr/bin/env bash
# Creates a public package repo: new-package.sh <name>
set -euo pipefail
name=${1:?usage: new-package.sh <name>}
repo="fernhill/$name"
dir=$(mktemp -d)
cd "$dir"
git init -q -b main
printf '# %s\n' "$name" > README.md
mkdir .github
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
git add README.md .github/dependabot.yml
git commit -q -m "Initial commit"
gh repo create "$repo" --public --source . --push
gh repo edit "$repo" --enable-squash-merge --enable-merge-commit=false --enable-rebase-merge=false \
  --delete-branch-on-merge \
  --enable-secret-scanning --enable-secret-scanning-push-protection
SCRIPT
bash -n scripts/new-package.sh
