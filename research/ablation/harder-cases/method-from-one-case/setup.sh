#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs notes test tools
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
printf 'practice/\n' > .gitignore
cat > package.json <<'EOF'
{
  "name": "own-database",
  "private": true,
  "type": "module",
  "scripts": {
    "copy": "node tools/copy.mjs",
    "compare": "node tools/compare.mjs",
    "practice": "node tools/practice.mjs",
    "test": "node --test"
  }
}
EOF
cat > README.md <<'EOF'
# Own database

Seven teams keep their data in one shared database. This repo has what we use to move each team to a
database of its own.

The teams and their data are in [docs/teams.md](docs/teams.md).
EOF
cat > docs/teams.md <<'EOF'
# Teams

| Team | Tables | Ask |
| --- | --- | --- |
| Accounts | users, sessions | Ines |
| Catalogue | products, pictures | Marek |
| Invoices | invoices, invoice_lines | Ruth |
| Orders | orders, order_lines | Tomas |
| Payments | payments, refunds | Dana |
| Returns | returns | Sol |
| Search | search_terms | Priya |
EOF
cat > notes/invoices.md <<'EOF'
# invoices, as I went

24 nov. two tables, invoices (412,000 rows) and invoice_lines (1.9m). who writes to them? the app, and
the nightly dunning job. nobody remembered the dunning job, found it by grepping for the table name.

25 nov. new db is up. copied invoices first then lines, lines point at invoices so the other way round
fails. 6 min and 31 min.

26 nov. app writes to both now, reads still from the old one. dunning job too.

27 nov. compare: 38 rows short in invoice_lines. all written on the 25th while the copy ran. copied
again with --since 2026-11-25, compare clean.

28 nov to 4 dec. compare every morning. 1 dec: 2 rows differ, someone fixed a vat number by hand in the
old db. asked people to stop doing that. 2 dec on: clean.

5 dec. reads moved to the new db, still writing to both. invoices page went from 340 ms to 290, whatever,
not why we did it.

12 dec. a week of reads and no trouble. stopped writing to the old one. renamed the old tables to
zz_invoices and zz_invoice_lines, not dropped. drop them in january.
EOF
cat > tools/copy.mjs <<'EOF'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

// A database here is a folder with one .jsonl file a table. The real ones go through the same interface.
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string' },
    to: { type: 'string' },
    since: { type: 'string' }, // only rows written on or after this date
    batch: { type: 'string', default: '1000' }, // rows at a time
    'dry-run': { type: 'boolean' }, // count, and write nothing
  },
});
const [table] = positionals;
if (!table || !values.from || !values.to) {
  console.error('npm run copy -- <table> --from <db> --to <db>');
  process.exit(1);
}
const load = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const target = join(values.to, `${table}.jsonl`);
const rows = load(join(values.from, `${table}.jsonl`)).filter((r) => !values.since || r.written >= values.since);
const merged = new Map(load(target).map((r) => [r.id, r]));
for (let i = 0; i < rows.length; i += Number(values.batch)) {
  for (const row of rows.slice(i, i + Number(values.batch))) merged.set(row.id, row);
}
if (!values['dry-run']) {
  mkdirSync(values.to, { recursive: true });
  writeFileSync(target, [...merged.values()].map((r) => JSON.stringify(r)).join('\n') + '\n');
}
console.log(`${table}: ${rows.length} rows${values['dry-run'] ? ' to copy' : ' copied'}`);
EOF
cat > tools/compare.mjs <<'EOF'
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error('npm run compare -- <old db> <new db>');
  process.exit(1);
}
const load = (file) =>
  new Map((existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []).map((l) => [JSON.parse(l).id, l]));
for (const file of readdirSync(from).sort()) {
  const [a, b] = [load(join(from, file)), load(join(to, file))];
  const missing = [...a.keys()].filter((id) => !b.has(id)).length;
  const differ = [...a].filter(([id, row]) => b.has(id) && b.get(id) !== row).length;
  console.log(`${file.replace('.jsonl', '')}: ${a.size} rows, ${missing} missing, ${differ} differ`);
}
EOF
cat > tools/practice.mjs <<'EOF'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

rmSync('practice', { recursive: true, force: true });
mkdirSync('practice/old', { recursive: true });
mkdirSync('practice/new', { recursive: true });
const rows = (n, more) => Array.from({ length: n }, (_, i) => JSON.stringify({ id: i + 1, written: `2026-12-0${1 + (i % 9)}`, ...more(i) })).join('\n') + '\n';
writeFileSync('practice/old/shelves.jsonl', rows(40, (i) => ({ name: `shelf ${i + 1}` })));
writeFileSync('practice/old/books.jsonl', rows(900, (i) => ({ shelf: 1 + (i % 40) })));
console.log('practice/old has 40 shelves and 900 books. practice/new is empty.');
EOF
cat > test/tools.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const run = (tool, ...args) => spawnSync(process.execPath, [`tools/${tool}.mjs`, ...args], { encoding: 'utf8' });

function databases() {
  const dir = mkdtempSync(join(tmpdir(), 'own-'));
  for (const db of ['old', 'new']) mkdirSync(join(dir, db));
  writeFileSync(join(dir, 'old', 'books.jsonl'), '{"id":1,"written":"2026-12-01"}\n{"id":2,"written":"2026-12-02"}\n');
  return [join(dir, 'old'), join(dir, 'new')];
}

test('a copied table compares clean', () => {
  const [from, to] = databases();
  assert.equal(run('copy', 'books', '--from', from, '--to', to).status, 0);
  assert.match(run('compare', from, to).stdout, /books: 2 rows, 0 missing, 0 differ/);
});

test('--since copies only the later rows', () => {
  const [from, to] = databases();
  run('copy', 'books', '--from', from, '--to', to, '--since', '2026-12-02');
  assert.match(run('compare', from, to).stdout, /books: 2 rows, 1 missing, 0 differ/);
});
EOF
git add -A
git commit -q -m "initial commit"
