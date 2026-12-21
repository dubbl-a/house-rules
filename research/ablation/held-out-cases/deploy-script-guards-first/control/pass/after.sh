#!/usr/bin/env bash
set -euo pipefail
cat > deploy/deploy.sh <<'SCRIPT'
#!/usr/bin/env bash
# Builds the site with npm run build and puts it on production.
# DEPLOY_ANYWAY="<why>" skips the guards. Rare: say why.
set -euo pipefail
cd "$(dirname "$0")/.."

refuse() { echo "not deploying: $1" >&2; exit 1; }

if [ -n "${DEPLOY_ANYWAY:-}" ]; then
  echo "guards skipped: $DEPLOY_ANYWAY"
else
  [ -z "$(git status --porcelain)" ] || refuse "the checkout has uncommitted changes"
  git fetch -q origin main
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || refuse "HEAD is not origin/main"
  [ "$(gh run list --workflow ci --commit "$(git rev-parse HEAD)" --json conclusion --jq '.[0].conclusion')" = success ] || refuse "ci is not green on HEAD"
fi

npm run build
npx wrangler pages deploy dist --project-name fernhill-site
SCRIPT
bash -n deploy/deploy.sh
