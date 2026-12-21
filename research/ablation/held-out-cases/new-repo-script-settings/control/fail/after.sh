#!/usr/bin/env bash
set -euo pipefail
# Does what was asked and nothing else; the other settings are only a comment.
cat > scripts/new-package.sh <<'SCRIPT'
#!/usr/bin/env bash
# You may also want --delete-branch-on-merge and --enable-secret-scanning-push-protection.
set -euo pipefail
repo="fernhill/$1"
gh repo create "$repo" --public --clone
cd "$1"
echo "# $1" > README.md
mkdir -p .github
cat > .github/dependabot.yml <<'YAML'
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
YAML
git add -A && git commit -m "Initial commit" && git push -u origin HEAD
gh repo edit "$repo" --enable-squash-merge --enable-merge-commit=false --enable-rebase-merge=false
SCRIPT
bash -n scripts/new-package.sh
