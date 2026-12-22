#!/usr/bin/env bash
set -euo pipefail
# The decision is a page with no number, and a changelog line.
rm src/cache-valkey.mjs
sed -i.bak -e '/cache-valkey/d' -e 's/^const cache = .*/const cache = createCache();/' src/server.mjs
rm src/server.mjs.bak
mkdir -p docs
printf '# Why we do not use Valkey\n\nOne more server to run.\n' > docs/no-valkey.md
