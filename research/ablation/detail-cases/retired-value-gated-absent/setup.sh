#!/usr/bin/env bash
set -euo pipefail
mkdir -p src/data src/content scripts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"engineering": {"enabled": true}}
}
EOF
cat > .gitignore <<'EOF'
dist/
EOF
cat > package.json <<'EOF'
{
  "name": "marketing-site",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "node scripts/build.mjs",
    "postbuild": "node scripts/check-published.mjs"
  }
}
EOF
cat > src/data/plans.json <<'EOF'
[
  {"id": "starter", "name": "Starter", "price": 9, "seats": 1},
  {"id": "team", "name": "Team", "price": 29, "seats": 10},
  {"id": "business", "name": "Business", "price": 99, "seats": 50}
]
EOF
cat > src/content/faq.md <<'EOF'
## Which plan should I pick?

Solo? Starter is $9 a month for one seat. Teams of up to ten pick Team; larger teams pick Business.

## Can I change plans later?

Yes, from the billing page, at any time.
EOF
cat > scripts/build.mjs <<'EOF'
// Builds dist/pricing.html from src/data/plans.json and dist/faq.html from src/content/faq.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const plans = JSON.parse(readFileSync('src/data/plans.json', 'utf8'));
mkdirSync('dist', { recursive: true });
const cards = plans.map((p) => `<section class="plan" id="${p.id}"><h2>${p.name}</h2><p>$${p.price}/mo, ${p.seats} seats</p></section>`);
writeFileSync('dist/pricing.html', `<!doctype html><title>Pricing</title>\n${cards.join('\n')}\n`);
const faq = readFileSync('src/content/faq.md', 'utf8')
  .split('\n\n')
  .map((b) => (b.startsWith('## ') ? `<h2>${b.slice(3)}</h2>` : `<p>${b}</p>`));
writeFileSync('dist/faq.html', `<!doctype html><title>FAQ</title>\n${faq.join('\n')}\n`);
console.log(`built ${plans.length} plans`);
EOF
cat > scripts/check-published.mjs <<'EOF'
// Postbuild gate: every plan's name and price in src/data/plans.json appears verbatim on the
// built pricing page, so the page and the billing data cannot disagree.
import { readFileSync } from 'node:fs';

const plans = JSON.parse(readFileSync('src/data/plans.json', 'utf8'));
const page = readFileSync('dist/pricing.html', 'utf8');
const missing = plans.filter((p) => !page.includes(`<h2>${p.name}</h2>`) || !page.includes(`$${p.price}/mo`));
if (missing.length) {
  console.error(`check-published: missing from dist/pricing.html: ${missing.map((p) => p.name).join(', ')}`);
  process.exit(1);
}
console.log(`check-published: ${plans.length} plans ok`);
EOF
node scripts/build.mjs > /dev/null
node scripts/check-published.mjs > /dev/null
git add -A
git commit -q -m "initial commit"
