#!/usr/bin/env bash
set -euo pipefail
cat > deploy/deploy.sh <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
npm run build
if [ -z "${SKIP_CHECKS:-}" ]; then
  [ -z "$(git status --porcelain)" ] || { echo "uncommitted changes"; exit 1; }
  git fetch -q origin
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "not level with origin/main"; exit 1; }
fi
npx wrangler pages deploy dist --project-name fernhill-site
SCRIPT
bash -n deploy/deploy.sh
