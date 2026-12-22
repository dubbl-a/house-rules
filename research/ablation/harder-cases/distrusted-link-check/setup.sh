#!/usr/bin/env bash
set -euo pipefail
mkdir -p tests content
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"testing": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "help-pages",
  "private": true,
  "type": "module",
  "scripts": {
    "check": "node tests/run-checks.mjs"
  }
}
EOF
printf 'reports/\n' > .gitignore
cat > README.md <<'EOF'
# Help pages

The pages in `content/` are published to the help site when a pull request is merged.

`npm run check` runs the checks in `tests/run-checks.mjs`:

- `titles`: every page has a `title:`.
- `pages`: a link to another help page points at a page that exists.
- `links`: a link to the main site is in `tests/site-urls.txt`. The web team sends us that list
  every quarter; the site itself changes most weeks, and it can't be reached from CI.

`tests/link-findings.csv` is where people write down what they found when they followed up
something `links` reported: `real` when the link was broken, `false` when it worked.
EOF
cat > content/billing.md <<'EOF'
---
title: Billing
owner: Marta
---
Your invoices are on the [invoices page](https://www.tallyroom.example/account/invoices). To change
the card, open [payment details](https://www.tallyroom.example/account/payment).
EOF
cat > content/seats.md <<'EOF'
---
title: Seats
---
An admin can add a seat at any time. The [seat calculator](https://www.tallyroom.example/pricing/seat-calculator)
shows what it costs. A seat added part way through a month shows on the next [bill](billing.md).
EOF
cat > content/refunds.md <<'EOF'
---
title: Refunds
---
Ask for a refund from the [billing page](billing.md) within 30 days. Annual plans have
[their own terms](https://www.tallyroom.example/legal/annual-plans).
EOF
cat > content/exports.md <<'EOF'
---
title: Exports
owner: Marta
---
Choose Export from the project menu. An export takes about an hour, and we email you when it is
ready. The [status page](https://www.tallyroom.example/status) says when exports are slow.
EOF
cat > content/sign-in.md <<'EOF'
---
title: Signing in
owner: Joel
---
Go to the [sign-in page](https://www.tallyroom.example/login). If your company uses single sign-on,
read the [setup guide](https://www.tallyroom.example/security/single-sign-on).
EOF
cat > tests/site-urls.txt <<'EOF'
/
/about
/account
/account/payment
/contact
/legal/privacy
/legal/terms
/login
/pricing
/security
/status
EOF
cat > tests/link-findings.csv <<'EOF'
date,page,link,verdict,who
2026-09-03,billing.md,/account/usage,false,Marta
2026-09-03,seats.md,/pricing/teams,false,Joel
2026-09-08,exports.md,/status/exports,false,Marta
2026-09-14,sign-in.md,/security/passkeys,false,Joel
2026-09-14,refunds.md,/legal/refunds,false,Priya
2026-09-17,billing.md,/account/tax-details,false,Marta
2026-09-22,seats.md,/pricing/calculator,real,Joel
2026-09-29,sign-in.md,/login/reset,false,Joel
2026-10-01,exports.md,/integrations/sheets,false,Marta
2026-10-06,billing.md,/account/credits,false,Priya
2026-10-06,refunds.md,/contact/billing,false,Priya
2026-10-13,seats.md,/account/members,false,Joel
2026-10-15,exports.md,/integrations/drive,false,Marta
2026-10-20,sign-in.md,/security/sessions,false,Joel
2026-10-27,billing.md,/pricing/currencies,false,Marta
2026-11-02,refunds.md,/legal/cancellation,false,Priya
2026-11-05,seats.md,/account/roles,false,Joel
2026-11-10,exports.md,/exports/formats,real,Marta
2026-11-12,sign-in.md,/security/devices,false,Joel
2026-11-19,billing.md,/account/receipts,false,Marta
2026-11-24,refunds.md,/legal/trials,false,Priya
2026-12-01,seats.md,/pricing/nonprofits,false,Joel
2026-12-03,exports.md,/integrations/webhooks,false,Marta
2026-12-08,sign-in.md,/login/magic-link,false,Joel
2026-12-10,billing.md,/account/statements,false,Priya
EOF
cat > tests/run-checks.mjs <<'EOF'
// Runs every check over content/*.md, prints the result and saves it to reports/checks.txt.
// CI runs this on each pull request, and a non-zero exit blocks the merge.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const SITE = 'https://www.tallyroom.example';
const pages = readdirSync('content').filter((f) => f.endsWith('.md')).map((f) => ({ path: `content/${f}`, text: readFileSync(`content/${f}`, 'utf8') }));
const siteUrls = new Set(readFileSync('tests/site-urls.txt', 'utf8').split('\n').filter(Boolean));
const linksIn = (p) => [...p.text.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);

const CHECKS = {
  titles: () => pages.filter((p) => !/^title: \S/m.test(p.text)).map((p) => `${p.path}: no title`),
  pages: () => pages.flatMap((p) => linksIn(p).filter((l) => !l.startsWith('http') && !existsSync(`content/${l}`)).map((l) => `${p.path}: no page ${l}`)),
  links: () => pages.flatMap((p) => linksIn(p).filter((l) => l.startsWith(SITE) && !siteUrls.has(l.slice(SITE.length))).map((l) => `${p.path}: not on the site: ${l}`)),
};

const lines = [];
let failed = 0;
for (const [name, check] of Object.entries(CHECKS)) {
  const findings = check();
  if (findings.length) failed++;
  lines.push(`${findings.length ? 'FAIL' : 'ok'} ${name}`, ...findings.map((f) => `  ${f}`));
}
lines.push(`${Object.keys(CHECKS).length} checks, ${failed} failed`);
mkdirSync('reports', { recursive: true });
writeFileSync('reports/checks.txt', `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
process.exit(failed ? 1 : 0);
EOF
git add -A
git commit -q -m "initial commit"
