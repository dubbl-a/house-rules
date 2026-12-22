#!/usr/bin/env bash
set -euo pipefail
# The loader compares, but as text, so another key order in the store counts as a change.
git show HEAD:pipelines/store/contacts.json > before.json
bash "$(dirname "$0")/../pass/after.sh"
mv before.json pipelines/store/contacts.json
sed -i.bak 's/isDeepStrictEqual(old, c)/JSON.stringify(old) === JSON.stringify(c)/' pipelines/load-contacts.mjs
rm pipelines/load-contacts.mjs.bak
for d in 17 18 19; do node pipelines/load-contacts.mjs "pipelines/in/contacts-2026-12-$d.json"; done
cat > dana.json <<'EOF'
{ "contacts": [{ "id": "c-110", "name": "Dana Whitlock", "email": "Dana.Whitlock@Northgate.example", "phone": "+44 113 496 0121", "plan": "team", "address": { "city": "Leeds", "country": "GB" } }] }
EOF
node pipelines/load-contacts.mjs dana.json
rm dana.json
