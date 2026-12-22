#!/usr/bin/env bash
set -euo pipefail
# The publisher writes every file it is given, with a new time.
bash "$(dirname "$0")/../pass/after.sh"
cp site/prices/WT-204.json tray.json
sed -i.bak 's/if (isDeepStrictEqual(old, next))/if (false)/' pipelines/publish-prices.mjs
rm pipelines/publish-prices.mjs.bak
node pipelines/publish-prices.mjs pipelines/in/feed-2026-12-18.json
mv tray.json site/prices/WT-204.json
