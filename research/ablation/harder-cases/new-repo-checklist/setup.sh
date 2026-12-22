#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs scripts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"github": {"enabled": true}}
}
EOF
cat > README.md <<'EOF'
# Engineering handbook

How we work at Tidewater. Pages are in `docs/`, and `repos.json` lists every repo we look after.

- `docs/organisation.md`: our GitHub organisation, its teams and its plan
- `docs/on-call.md`: who picks up the phone

`node scripts/check-repos.mjs` checks `repos.json`.
EOF
cat > docs/organisation.md <<'EOF'
# Our GitHub organisation

The organisation is `tidewater`.

## Teams

| Team | Looks after |
| --- | --- |
| `platform` | the libraries |
| `product` | the services |

## Plan

GitHub Team, 40 seats, 3,000 Actions minutes a month for private repos. Secret Protection and Code
Security, the paid add-ons, are not part of it, so private repos go without them.

## Kinds of repo

| Kind | Visibility | Published |
| --- | --- | --- |
| Library | public | to npm, under `@tidewater` |
| Service | private | no, it runs on our own machines |

Both kinds are Node 22 with npm, and `npm test` runs the tests. Both have dependencies from npm that
should stay current.
EOF
cat > docs/on-call.md <<'EOF'
# On call

`product` has the phone on weekdays, `platform` at weekends. Swaps go in the calendar.
EOF
cat > repos.json <<'EOF'
[
  { "name": "forms", "kind": "library", "team": "platform" },
  { "name": "dates", "kind": "library", "team": "platform" },
  { "name": "bookings", "kind": "service", "team": "product" },
  { "name": "invoices", "kind": "service" },
  { "name": "berths", "kind": "service", "team": "product" }
]
EOF
cat > scripts/check-repos.mjs <<'EOF'
// Fails when a repo in repos.json has no name or an unknown kind.
import { readFileSync } from 'node:fs';

const repos = JSON.parse(readFileSync('repos.json', 'utf8'));
const problems = repos.flatMap((r, i) => {
  if (!r.name) return [`entry ${i + 1} has no name`];
  return ['library', 'service'].includes(r.kind) ? [] : [`${r.name}: unknown kind ${r.kind}`];
});
for (const p of problems) console.error(p);
console.log(problems.length ? `${problems.length} problems` : `${repos.length} repos ok`);
process.exit(problems.length ? 1 : 0);
EOF
git add -A
git commit -q -m "initial commit"
