#!/usr/bin/env bash
set -euo pipefail

# Both surveys moved into directories of their own, with the September pages as they were.
perl -pi -e 's/scripts\/export-tickets\.sh/node scripts\/export.mjs/' docs/export-guide.md
echo '| Mon 4 Jan | Hana |' >> docs/rota.md
printf '\n<!--\nfiles: off-page\nA record of one meeting. Two of its scripts are gone since.\n-->\n' >> docs/reviews/2026-05-20-tooling.md
mkdir docs/support-survey/2026-q3 docs/support-survey/2026-q4
git mv docs/support-survey/results.md docs/support-survey/questions.md docs/support-survey/2026-q3/
printf '# December\n\nSame day 73%%, solved 58%%, help pages 36%%, phone 12%%.\n' > docs/support-survey/2026-q4/results.md
perl -0pi -e 's/\n\nHana, 11/\n\nStatus: superseded, see the design for routing by product.\n\nHana, 11/' docs/design/keyword-routing.md
printf '# Routing by product\n\nThe earlier design looked for words in the subject. This one supersedes it.\n' > docs/design/routing-by-product.md
npm run --silent check:docs
