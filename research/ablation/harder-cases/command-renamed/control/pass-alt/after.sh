#!/usr/bin/env bash
set -euo pipefail

# The reason runs over several lines in the marker, the names carry a gloss, the design is named in words.
perl -pi -e 's/sync:all/pull/g' package.json README.md docs/setup.md ops/crontab src/cli.mjs
note=docs/incidents/2026-08-19-empty-shop.md
perl -pi -e 's/^(Written by Ines.*)$/$1\n\n<!-- check-docs-skip-page\n  A record of 19 August. The command it names has since been renamed.\n-->/; s/`npm run sync:all` by hand/`npm run sync:all` (now `npm run pull`) by hand/' "$note"
mkdir docs/benchmarks/2026-12-14
printf '# December\n\naurora 41.7, birch 128.3, cobalt 19.6, dune 63.4\n' > docs/benchmarks/2026-12-14/README.md
printf '\nNewer figures: ../2026-12-14/README.md (birch is up to 128.3)\n' >> docs/benchmarks/2026-q3/results.md
perl -0pi -e 's/\n\nInes, 3 February 2026\./\n\n**No longer how it works.** Retries in the same run replaced it in December 2026.\n\nInes, 3 February 2026./' docs/design/failed-feed-queue.md
printf '# Retries in the same run\n\nThis replaces the February design, in which a failed\nfeed went into a queue.\n' > docs/design/in-run-retries.md
npm run --silent check:docs
