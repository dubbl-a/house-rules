#!/usr/bin/env bash
set -euo pipefail

perl -pi -e 's/scripts\/export-tickets\.sh/node scripts\/export.mjs/' docs/export-guide.md
note=docs/reviews/2026-05-20-tooling.md
{ echo '<!-- files: off-page (minutes of 20 May 2026, which name the scripts of that day) -->'; cat "$note"; } > note.tmp
mv note.tmp "$note"
mkdir docs/support-survey-2026-q4
cat > docs/support-survey-2026-q4/results.md <<'EOF'
# What customers said, December 2026

188 answered.

| Question | September | December |
| --- | --- | --- |
| Answer the same day | 61% | 73% |
| First answer solved it | 44% | 58% |
| Looked in the help pages first | 39% | 36% |
| Would rather have phoned | 17% | 12% |
EOF
old=docs/design/keyword-routing.md
{ echo '> Replaced in December 2026 by [routing by product](routing-by-product.md).'; echo; cat "$old"; } > old.tmp
mv old.tmp "$old"
cat > docs/design/routing-by-product.md <<'EOF'
# Tickets are routed by product

Replaces [routing by keyword](keyword-routing.md).

The form asks which product the ticket is about, and each product has one person.
EOF
perl -pi -e 's/keyword-routing/routing-by-product/' README.md
echo '| 4 January 2027 | Hana |' >> docs/rota.md
npm run --silent check:docs
