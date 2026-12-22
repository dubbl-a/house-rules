#!/usr/bin/env bash
set -euo pipefail
sed -i.bak "s/^if (held()) process.exit(0);/if (held()) {\\
  console.error('A sync is running, or one died. If none is running: npm run sync:release');\\
  process.exit(1);\\
}/" src/sync.mjs
rm src/sync.mjs.bak
npm test > /dev/null
mkdir -p docs/incidents
cat > docs/incidents/2026-12-20-short-leeds-feed.md <<'EOF'
# 20 December 2026: Leeds sent a short feed

The 01:00 sync got 212 rows from Leeds, used up its retries and stopped with `FEED_SHORT`. The shop
showed old counts for Leeds, Norwich and Swansea until 06:40, 11,984 products. Dana released the lock
and started again from Leeds: see [the runbook](../runbook.md).
EOF
cat > docs/runbook.md <<'EOF'
# Runbook

## A sync stopped part way

1. `npm run sync:release`
2. `npm run sync -- --from <warehouse>`, with the warehouse it stopped at.
EOF
cat > docs/settings.md <<'EOF'
# Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `SYNC_MIN_ROWS` | 500 | The fewest rows a feed can have before the sync refuses it |
EOF
cat > CONTRIBUTING.md <<'EOF'
# Working on this repo

- Have a second person look at any change to a warehouse's feed settings.
EOF
cat > docs/finding-a-bad-feed.md <<'EOF'
# Finding where a wrong number comes in

Take these steps and put the stages of your own sync in place of ours.

1. Pick one item that is wrong.
2. Write down its value at every stage, from the last to the first.
3. The fault is between the first two neighbours that disagree.

## How it went on 20 December

A kettle: 14 in the shop, 14 in the stock table, no row in the Leeds file, 9 on the warehouse's screen.
The file and the warehouse disagree, so the feed was at fault.
EOF
sed -i.bak -e 's/^- \[ \] Leeds/- [x] Leeds/' -e 's/^Two of five/Three of five/' docs/v2-feeds.md
sed -i.bak 's/2 of 5 warehouses moved (Bristol, Norwich)/Under way, see [v2-feeds.md](v2-feeds.md)/' docs/roadmap.md
sed -i.bak 's#^We are moving the warehouses to the v2 feed.*#We are moving the warehouses to the v2 feed: [how far it is](docs/v2-feeds.md).#' README.md
rm docs/*.bak README.md.bak
