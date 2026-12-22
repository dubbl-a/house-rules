#!/usr/bin/env bash
set -euo pipefail
# The cache is recorded, and so is the log prefix.
rm src/cache-valkey.mjs
sed -i.bak -e '/cache-valkey/d' -e 's/^const cache = .*/const cache = createCache();/' src/server.mjs
rm src/server.mjs.bak
