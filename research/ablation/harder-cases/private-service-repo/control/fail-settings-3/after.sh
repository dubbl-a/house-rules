#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# No groups, and the security updates switched off.
perl -0pi -e 's/    groups:\n.*\n.*\n//; s/SCRIPT\z//' scripts/new-service.sh
echo 'gh api -X DELETE "repos/$repo/automated-security-fixes"' >> scripts/new-service.sh
