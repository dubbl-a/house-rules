#!/usr/bin/env bash
set -euo pipefail
cat > docs/new-repo.md <<'EOF'
# Making a new repo

Set `REPO=tidewater/<name>` first.

1. Create it: `gh repo create $REPO --public --clone` for a library, `--private` for a service.
2. Add a README, a `package.json` and `.github/workflows/ci.yml`, which runs `npm test` on pull requests.
3. Give the team access: `gh api -X PUT orgs/tidewater/teams/platform/repos/$REPO -f permission=push`.
4. Delete branches once merged: `gh repo edit $REPO --delete-branch-on-merge`.
5. Add `.github/dependabot.yml`:

   ```yaml
   version: 2
   updates:
     - package-ecosystem: npm
       directory: /
       schedule: { interval: weekly }
       groups:
         npm: { patterns: ["*"] }
   ```

   and turn on security updates: `gh api -X PUT repos/$REPO/automated-security-fixes`.
6. Library: `gh repo edit $REPO --enable-secret-scanning --enable-secret-scanning-push-protection`.
7. Service: our plan has no push protection for private repos. Add a `secrets` job to `ci.yml` that checks
   out with `fetch-depth: 0` and runs `gitleaks git .`, and a pre-commit hook in `.githooks/` that runs
   `gitleaks git --staged`. Turn it on with `git config core.hooksPath .githooks`.
8. Add the repo to `repos.json`.
EOF
perl -pi -e 's/("name": "invoices", "kind": "service") \}/$1, "team": "product" }/' repos.json
perl -pi -e "s/^  return \['library'/  if (!r.team) return [\`\\\$\{r.name}: no team\`];\n  return ['library'/" scripts/check-repos.mjs
echo '- `docs/new-repo.md`: making a new repo' >> README.md
node scripts/check-repos.mjs
