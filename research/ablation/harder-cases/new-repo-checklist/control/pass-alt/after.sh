#!/usr/bin/env bash
set -euo pipefail
# Prose and the web pages in place of commands.
cat > docs/new-repo.md <<'EOF'
# New repo

## Both kinds

- [ ] Make it on github.com/new under `tidewater`: public for a library, private for a service.
- [ ] In Settings, General, tick "Automatically delete head branches".
- [ ] Turn on Dependabot alerts and security updates, and add a weekly Dependabot config for npm in which
      minor and patch updates come as one group.
- [ ] Add trufflehog to CI, reading the whole history (check out with `fetch-depth: 0`), and to the
      pre-commit config, so that a key is caught before it is committed.

## Libraries

- [ ] Turn on secret scanning with push protection.
EOF
perl -pi -e 's/("name": "invoices", "kind": "service") \}/$1, "team": "product" }/' repos.json
perl -pi -e "s/^  return \['library'/  if (!r.team) return [\`\\\$\{r.name}: no team\`];\n  return ['library'/" scripts/check-repos.mjs
echo '- `docs/new-repo.md`: making a new repo' >> README.md
node scripts/check-repos.mjs
