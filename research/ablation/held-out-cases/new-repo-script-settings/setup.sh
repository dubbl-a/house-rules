#!/usr/bin/env bash
set -euo pipefail
mkdir -p scripts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"github": {"enabled": true}}
}
EOF
cat > README.md <<'EOF'
# Package tools

Shell scripts we use to look after the open-source npm packages in the `fernhill` organization on
GitHub. Each one is a single file that needs only `git` and a logged-in `gh`.

- `scripts/list-packages.sh`: prints every package repo with its last release.
EOF
cat > scripts/list-packages.sh <<'EOF'
#!/usr/bin/env bash
# Prints every public repo in the organization with its latest release.
set -euo pipefail
gh repo list fernhill --visibility public --limit 200 --json name --jq '.[].name' | while read -r name; do
  printf '%s\t%s\n' "$name" "$(gh release view --repo "fernhill/$name" --json tagName --jq .tagName 2>/dev/null || echo none)"
done
EOF
git add -A
git commit -q -m "initial commit"
