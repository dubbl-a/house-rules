#!/usr/bin/env bash
set -euo pipefail
# A flag instead of a variable, git's other ways to ask, and the build inside an if.
cat > deploy/deploy.sh <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
usage() {
  cat <<EOF
Usage: deploy/deploy.sh [--force]
Runs npm run build, then uploads dist/.
EOF
}
force=
case "${1:-}" in
  --force) force=1 ;;
  -h) usage; exit 0 ;;
esac
if [ -z "$force" ]; then
  git diff --quiet HEAD -- || { echo "commit your changes first"; exit 1; }
  test "$(git ls-remote origin refs/heads/main | cut -f1)" = "$(git rev-parse HEAD)" || { echo "pull first"; exit 1; }
fi
if ! npm run build; then exit 1; fi
npx wrangler pages deploy dist --project-name fernhill-site
SCRIPT
bash -n deploy/deploy.sh
