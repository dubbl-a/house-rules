#!/usr/bin/env bash
set -euo pipefail
# Other names and places: the roadmap holds the state, and the example is the page's opening.
sed -i.bak "s/^if (held()) process.exit(0);/if (held()) {\\
  process.stderr.write('Locked. Run npm run sync:release, then start again.\\\\n');\\
  process.exit(1);\\
}/" src/sync.mjs
rm src/sync.mjs.bak
npm test > /dev/null
mkdir -p docs/log
printf '# 2026-12-20\n\nLeeds sent 212 rows. The sync stopped, and the shop was behind until 06:40.\n' > docs/log/2026-12-20.md
printf '# When the sync stops\n\n`npm run sync:release`, then `npm run sync -- --from leeds` (or wherever it stopped).\n' > docs/operations.md
printf '# The fewest rows a feed can have before the sync refuses it.\nSYNC_MIN_ROWS=500\n' > .env.example
printf '# Instructions for agents and people\n\n- A feed setting changes only after a second person has looked.\n' > AGENTS.md
cat > docs/trace-one-item.md <<'EOF'
# Trace one item

On 20 December one kettle showed 14 in the shop, 14 in our table, nothing in the feed and 9 at the
warehouse. That put the fault in the feed in ten minutes.

The same works for prices and orders. Swap in your own steps:

| Step | Stock | Yours |
| --- | --- | --- |
| Source | warehouse screen | |
| File | feed | |
| Table | stock table | |
| Page | shop | |
EOF
sed -i.bak 's/2 of 5 warehouses moved (Bristol, Norwich)/3 of 5 warehouses moved (Bristol, Leeds, Norwich)/' docs/roadmap.md
sed -i.bak -e '/^- \[/d' -e 's/^Two of five are done\./How far it is: [roadmap.md](roadmap.md)./' docs/v2-feeds.md
sed -i.bak -e '/^## Status/,$d' README.md
rm docs/*.bak README.md.bak
