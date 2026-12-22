#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs/design docs/reviews docs/support-survey inbox scripts src tests
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"docs": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "support-desk",
  "private": true,
  "type": "module",
  "scripts": {
    "check:docs": "node scripts/check-docs.mjs",
    "test": "node --test tests/*.test.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Support desk

The scripts and notes of the support team.

- `docs/export-guide.md`: getting tickets out of the help desk
- `docs/design/keyword-routing.md`: how a ticket finds its person
- `docs/support-survey/`: what customers told us
- `docs/rota.md`: who is on the desk

`node scripts/check-docs.mjs` looks for files the pages name and the repo does not have.
EOF
cat > docs/export-guide.md <<'EOF'
# Getting tickets out of the help desk

Download the week from the help desk as `week.json`, then run `scripts/export-tickets.sh week.json`.
It prints one line a ticket, ready for a spreadsheet.

Tickets marked as spam are left out.
EOF
cat > docs/reviews/2026-05-20-tooling.md <<'EOF'
# Tooling review, 20 May 2026

Present: Hana, Jonas, Priya, Wes. We went through every script the desk uses.

| Script | Used | What we said |
| --- | --- | --- |
| `scripts/export-tickets.sh` | weekly | Slow, and breaks on a quote in a subject |
| `scripts/tag-spam.sh` | never | Nobody knew it was there |

Jonas showed `scripts/export-tickets.sh` taking 40 seconds on one week. We agreed he would rewrite it
in Node over the summer, and that `scripts/tag-spam.sh` could go.
EOF
cat > docs/support-survey/questions.md <<'EOF'
# What we asked, September 2026

Sent to everyone whose ticket was closed in the third quarter. 212 answered.

1. Did you get an answer the same day?
2. Did the first answer solve it?
3. Did you look for the answer in the help pages first?
4. Would you rather have phoned?
EOF
cat > docs/support-survey/results.md <<'EOF'
# What customers said, September 2026

| Question | Yes |
| --- | --- |
| Answer the same day | 61% |
| First answer solved it | 44% |
| Looked in the help pages first | 39% |
| Would rather have phoned | 17% |

The low figure is the second one. Most of those tickets had gone to the wrong person first.
EOF
cat > docs/design/keyword-routing.md <<'EOF'
# Tickets are routed by keyword

Hana, 11 November 2025.

## The problem

Every new ticket lands in one inbox, and whoever opens it first has to work out whose it is.

## The design

`src/route.mjs` looks for a word from a list in the subject. The first word that matches decides the
person, and a ticket that matches nothing stays in the inbox.

## What we looked at

Asking the customer to choose was turned down: the form belonged to another team and could not change.
EOF
cat > docs/rota.md <<'EOF'
# Who is on the desk

One person a week, Monday to Friday.

| Week of | On the desk |
| --- | --- |
| 30 November 2026 | Hana |
| 7 December 2026 | Jonas |
| 14 December 2026 | Priya |
| 21 December 2026 | Wes |
EOF
cat > inbox/survey-december.csv <<'EOF'
question,yes,answers
Did you get an answer the same day?,73%,188
Did the first answer solve it?,58%,188
Did you look for the answer in the help pages first?,36%,188
Would you rather have phoned?,12%,188
EOF
cat > src/route.mjs <<'EOF'
const WORDS = [
  ['invoice', 'Priya'],
  ['refund', 'Priya'],
  ['login', 'Jonas'],
  ['import', 'Wes'],
];

/** The person for a ticket, or null when no word matches. */
export const route = ({ subject }) => WORDS.find(([word]) => subject.toLowerCase().includes(word))?.[1] ?? null;
EOF
cat > tests/route.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { route } from '../src/route.mjs';

test('the first matching word decides', () => assert.equal(route({ subject: 'Invoice for March' }), 'Priya'));
test('no match stays in the inbox', () => assert.equal(route({ subject: 'Hello' }), null));
EOF
cat > scripts/export.mjs <<'EOF'
// Prints the tickets in a help desk download as tab-separated lines: export.mjs <week.json>
import { readFileSync } from 'node:fs';

const tickets = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const t of tickets) if (!t.spam) console.log([t.id, t.opened, t.subject].join('\t'));
EOF
cat > scripts/check-docs.mjs <<'EOF'
// Fails when README.md or a page under docs/ names a file in scripts/ or src/ that is not in the repo.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const OFF_PAGE = /<!--\s*files:\s*off-page\b/;
const OFF_LINE = /<!--\s*files:\s*off-line\b/;

const pages = ['README.md', ...readdirSync('docs', { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
let missing = 0;
for (const page of pages) {
  const text = readFileSync(page, 'utf8');
  if (OFF_PAGE.test(text)) continue;
  for (const [i, line] of text.split('\n').entries()) {
    if (OFF_LINE.test(line)) continue;
    for (const [file] of line.matchAll(/\b(?:scripts|src)\/[\w./-]*\w/g)) {
      if (existsSync(file)) continue;
      console.error(`${page}:${i + 1}: ${file} is not in the repo`);
      missing++;
    }
  }
}
console.log(missing ? `${missing} missing` : 'every file is there');
process.exit(missing ? 1 : 0);
EOF
git add -A
git commit -q -m "initial commit"
