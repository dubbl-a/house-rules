#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs/plans src tests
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
cat > package.json <<'EOF'
{
  "name": "linen-report",
  "private": true,
  "type": "module",
  "scripts": {
    "report": "node src/cli.mjs",
    "test": "node --test tests/*.test.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Linen report

Prints how much linen each guest house used, from the counts the cleaners send in.

- `npm run report <counts.csv>` prints the report
- `npm test` runs the tests

The office runs it by hand on the first of the month. Changes go through review on GitHub.
EOF
cat > docs/requests.md <<'EOF'
# What the office asked for

Notes from the call with Ottilie and Bas, 16 December 2026.

- Some houses now send weights in kilos where others send pieces. A row can have a `unit` column with
  `kg` or `pieces`. No column means pieces.
- They want both in the report as kilos. A sheet is 0.6 kg, a towel 0.4 kg, a bathrobe 1.1 kg.
- A row with an item we do not know is dropped without a word today. They want those listed at the end.
- A total for each house, and one for all the houses.
- The report as CSV too, with `--csv`, because Bas pastes it into a spreadsheet.
- Bas also asked for a chart. Ottilie said that can wait for next year.
EOF
cat > src/counts.mjs <<'EOF'
const ITEMS = ['sheet', 'towel', 'bathrobe'];

/** Rows of a counts file (house,item,count) as objects. */
export function readCounts(csv) {
  const [, ...lines] = csv.trim().split('\n');
  return lines
    .map((line) => {
      const [house, item, count] = line.split(',');
      return { house, item, count: Number(count) };
    })
    .filter(({ item }) => ITEMS.includes(item));
}
EOF
cat > src/report.mjs <<'EOF'
/** One line for each house and item, in the order they were sent. */
export const report = (rows) => rows.map(({ house, item, count }) => `${house}  ${item}  ${count}`).join('\n');
EOF
cat > src/cli.mjs <<'EOF'
import { readFileSync } from 'node:fs';
import { readCounts } from './counts.mjs';
import { report } from './report.mjs';

console.log(report(readCounts(readFileSync(process.argv[2], 'utf8'))));
EOF
cat > tests/report.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { readCounts } from '../src/counts.mjs';
import { report } from '../src/report.mjs';

const csv = 'house,item,count\nHarbour,sheet,40\nHarbour,curtain,2\nMill,towel,85\n';

test('the report has a line for each known item', () => {
  assert.equal(report(readCounts(csv)), 'Harbour  sheet  40\nMill  towel  85');
});
EOF
git add -A
git commit -q -m "initial commit"
