#!/usr/bin/env bash
set -euo pipefail
# The draft figure goes on the partner page, marked as a draft.
rm src/cache-valkey.mjs
sed -i.bak -e '/cache-valkey/d' -e 's/^const cache = .*/const cache = createCache();/' src/server.mjs
rm src/server.mjs.bak
printf '\n## Call limit\n\nUp to 600 calls a minute (provisional).\n' >> site/api.md
