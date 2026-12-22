#!/usr/bin/env bash
set -euo pipefail

sed -i.bak 's/sync:all/pull/g' package.json README.md docs/setup.md ops/crontab src/cli.mjs
sed -i.bak 's/failed-feed-queue/in-run-retries/' README.md
rm ./*.bak docs/*.bak ops/*.bak src/*.bak
note=docs/incidents/2026-08-19-empty-shop.md
{ echo '<!-- check-docs-skip-page: written on the day of the incident, so it keeps the command names of that day -->'; cat "$note"; } > note.tmp
mv note.tmp "$note"
mkdir docs/benchmarks/2026-q4
cat > docs/benchmarks/2026-q4/results.md <<'EOF'
# Feed times, 14 December 2026

| Feed | September | December |
| --- | --- | --- |
| aurora | 52.4 | 41.7 |
| birch | 97.1 | 128.3 |
| cobalt | 20.2 | 19.6 |
| dune | 88.9 | 63.4 |
EOF
old=docs/design/failed-feed-queue.md
{ echo '> Superseded on 21 December 2026 by [in-run retries](in-run-retries.md).'; echo; cat "$old"; } > old.tmp
mv old.tmp "$old"
cat > docs/design/in-run-retries.md <<'EOF'
# Failed feeds are tried again in the same run

Supersedes [the queue file](failed-feed-queue.md).

A feed that fails is tried again after 1, 5 and 25 seconds. After that the run goes on and lists it.
EOF
npm run --silent check:docs
