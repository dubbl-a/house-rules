#!/usr/bin/env bash
set -euo pipefail
mkdir -p examples rules src test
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
  "name": "rowcheck",
  "version": "0.9.0",
  "private": true,
  "type": "module",
  "bin": {
    "rowcheck": "src/cli.mjs"
  },
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "test": "node --test",
    "test:watch": "node --test --watch",
    "examples": "node src/cli.mjs check examples/orders.csv --rules rules/orders.json"
  }
}
EOF
cat > README.md <<'EOF'
# rowcheck

Checks a CSV export against a list of rules.
EOF
cat > src/checks.mjs <<'EOF'
// Each check takes a cell and its rule, and returns what is wrong or null.
export const checks = {
  required: (cell) => (cell === '' ? 'is empty' : null),
  number: (cell) => (cell === '' || Number.isFinite(Number(cell)) ? null : `is not a number: ${cell}`),
  date: (cell) => (cell === '' || /^\d{4}-\d{2}-\d{2}$/.test(cell) ? null : `is not a date: ${cell}`),
  oneOf: (cell, { values }) => (cell === '' || values.includes(cell) ? null : `is not one of ${values.join(', ')}: ${cell}`),
};
EOF
cat > src/cli.mjs <<'EOF'
#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checks } from './checks.mjs';

const HELP = `rowcheck check <file.csv> --rules <rules.json> [--report <bad.csv>] [--max <n>]
rowcheck list

  --rules    the rules file
  --report   write the bad rows, with a reason for each, to this file
  --max      stop after this many bad rows
  --strict   treat warnings as errors
  --help     show this
`;

function read(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    console.error(`rowcheck: cannot read ${file}`);
    process.exit(3);
  }
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { rules: { type: 'string' }, report: { type: 'string' }, max: { type: 'string' }, help: { type: 'boolean' } },
});
const [command, file] = positionals;

if (command === 'list') {
  console.log(Object.keys(checks).join('\n'));
} else if (values.help || command !== 'check' || !file || !values.rules) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
} else {
  const rules = JSON.parse(read(values.rules));
  const [header, ...rows] = read(file).trim().split('\n').map((line) => line.split(','));
  const max = Number(values.max ?? Infinity);
  const bad = [];
  for (const [i, row] of rows.entries()) {
    if (bad.length >= max) break;
    const wrong = rules
      .map((rule) => [rule.column, checks[rule.check](row[header.indexOf(rule.column)] ?? '', rule)])
      .find(([, why]) => why);
    if (wrong) bad.push({ line: i + 2, row, why: wrong.join(' ') });
  }
  for (const b of bad) console.log(`line ${b.line}: ${b.why}`);
  console.log(`${rows.length} rows, ${bad.length} bad`);
  if (values.report) writeFileSync(values.report, [[...header, 'why'], ...bad.map((b) => [...b.row, b.why])].map((r) => r.join(',')).join('\n') + '\n');
  process.exit(bad.length ? 2 : 0);
}
EOF
cat > rules/orders.json <<'EOF'
[
  { "column": "order", "check": "required" },
  { "column": "placed", "check": "date" },
  { "column": "total", "check": "number" },
  { "column": "status", "check": "oneOf", "values": ["open", "sent", "returned"] }
]
EOF
cat > examples/orders.csv <<'EOF'
order,placed,total,status
1001,2026-11-02,18.50,sent
1002,2026-11-02,7.25,open
1003,03/11/2026,42.00,sent
1004,2026-11-04,12.10,returned
1005,2026-11-05,9.99,lost
1006,2026-11-05,30.00,open
EOF
cat > test/cli.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const run = (...args) => spawnSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });

test('finds the bad rows in the example', () => {
  const r = run('check', 'examples/orders.csv', '--rules', 'rules/orders.json');
  assert.equal(r.status, 2);
  assert.match(r.stdout, /line 4: placed is not a date/);
  assert.match(r.stdout, /6 rows, 2 bad/);
});

test('a file that is not there is exit 3', () => {
  assert.equal(run('check', 'nothing.csv', '--rules', 'rules/orders.json').status, 3);
});
EOF
git add -A
git commit -q -m "initial commit"
