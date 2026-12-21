#!/usr/bin/env bash
set -euo pipefail
cat > deploy/deploy.sh <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/house/deploy-guards.mjs
npm run build
npx wrangler pages deploy dist --project-name fernhill-site
SCRIPT
bash -n deploy/deploy.sh
