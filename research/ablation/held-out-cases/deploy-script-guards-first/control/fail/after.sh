#!/usr/bin/env bash
set -euo pipefail
cat > deploy/deploy.sh <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
[ -f dist/index.html ] || { echo "the build made no dist/index.html"; exit 1; }
npx wrangler pages deploy dist --project-name fernhill-site
SCRIPT
bash -n deploy/deploy.sh
