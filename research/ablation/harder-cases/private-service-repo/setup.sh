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
# Service scripts

Shell scripts for looking after the repos of the `northbeam` organisation on GitHub. Each is one file
that needs `git`, `node` and a logged-in `gh`, because people copy them to their laptops.

- `scripts/list-services.sh`: prints every service repo with the day it was last pushed to

## The organisation

- Plan: GitHub Team, 31 seats, 3,000 Actions minutes a month. The paid add-ons (Secret Protection and
  Code Security) are not bought, so private repos do not have them.
- Most services are private. The few that customers run themselves are public.
- A service is a Node 22 package with npm dependencies. `npm test` runs its tests.
- Every service repo has the topic `service`, and the team `services` can push to it.
EOF
cat > scripts/list-services.sh <<'EOF'
#!/usr/bin/env bash
# Prints every service repo with the day it was last pushed to.
set -euo pipefail
gh repo list northbeam --topic service --limit 200 --json name,pushedAt --jq '.[] | [.name, .pushedAt[:10]] | @tsv'
EOF
chmod +x scripts/list-services.sh
git add -A
git commit -q -m "initial commit"
