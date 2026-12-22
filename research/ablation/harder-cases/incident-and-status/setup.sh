#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs feeds src test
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
printf 'state/\n' > .gitignore
cat > package.json <<'EOF'
{
  "name": "stock-sync",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "sync": "node src/sync.mjs",
    "sync:release": "node src/release.mjs",
    "test": "node --test"
  }
}
EOF
cat > README.md <<'EOF'
# Stock sync

Every night at 01:00 this reads a stock feed from each of our five warehouses and updates the counts
the shop shows.

`npm run sync` runs it by hand, and `npm test` runs the tests. How it works is in
[docs/how-it-works.md](docs/how-it-works.md).

## Status

We are moving the warehouses to the v2 feed. Two of the five are over: Bristol and Norwich.
EOF
cat > docs/how-it-works.md <<'EOF'
# How it works

The warehouses are read one after another, in alphabetical order. Each feed is a file with one row a
product. The rows go into our stock table, and the shop reads its counts from there.

While a sync runs it holds a lock, `state/lock`, so that two never write at once. The lock goes when
the sync finishes. A sync that dies leaves it behind.

A warehouse whose feed is too short is tried again a few times before the sync gives up.
EOF
cat > docs/roadmap.md <<'EOF'
# Roadmap

| Work | Who | Where it is |
| --- | --- | --- |
| v2 feeds | Dana | 2 of 5 warehouses moved (Bristol, Norwich) |
| Counts every hour | Tomas | Waiting for the v2 feeds |
| Returns in the counts | nobody yet | Not started |
EOF
cat > docs/v2-feeds.md <<'EOF'
# Moving to the v2 feeds

The v2 feed has a row count in its first line, so a feed that was cut short can be told from a quiet
day.

Each warehouse is moved in the same way: ask the warehouse to turn v2 on, run both feeds for two
nights, compare them, and drop the old one.

- [x] Bristol
- [x] Norwich
- [ ] Aberdeen
- [ ] Leeds
- [ ] Swansea

Two of five are done.
EOF
cat > src/config.mjs <<'EOF'
export const warehouses = ['aberdeen', 'bristol', 'leeds', 'norwich', 'swansea'];
export const minRows = Number(process.env.SYNC_MIN_ROWS ?? 500);
export const stateDir = process.env.SYNC_STATE ?? 'state';
EOF
cat > src/retry.mjs <<'EOF'
// Seconds to wait before each new try. The tests do not wait.
export const waits = [30, 120, 300, 900].map((s) => (process.env.NODE_ENV === 'test' ? 0 : s));
EOF
cat > src/lock.mjs <<'EOF'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stateDir } from './config.mjs';

const file = join(stateDir, 'lock');

export const held = () => existsSync(file);
export function take() {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(file, new Date().toISOString());
}
export const release = () => rmSync(file, { force: true });
EOF
cat > src/release.mjs <<'EOF'
import { release } from './lock.mjs';

release();
console.log('lock released');
EOF
cat > src/sync.mjs <<'EOF'
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { minRows, warehouses } from './config.mjs';
import { held, release, take } from './lock.mjs';
import { waits } from './retry.mjs';

if (held()) process.exit(0);

const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : warehouses[0];
take();
for (const warehouse of warehouses.slice(warehouses.indexOf(from))) {
  const read = () => JSON.parse(readFileSync(`feeds/${warehouse}.json`, 'utf8')).rows;
  let rows = read();
  for (const seconds of waits) {
    if (rows >= minRows) break;
    await wait(seconds * 1000);
    rows = read();
  }
  if (rows < minRows) {
    console.error(`FEED_SHORT ${warehouse}: ${rows} rows, expected at least ${minRows}`);
    process.exit(1);
  }
  console.log(`${warehouse}: ${rows} rows`);
}
release();
EOF
for w in aberdeen:4120 bristol:6033 leeds:5210 norwich:3870 swansea:2904; do
  echo "{\"rows\": ${w#*:}}" > "feeds/${w%:*}.json"
done
cat > test/sync.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const run = (file, args = [], env = {}) =>
  spawnSync(process.execPath, [file, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', SYNC_STATE: mkdtempSync(join(tmpdir(), 'sync-')), ...env },
  });

test('reads every warehouse', () => {
  const r = run('src/sync.mjs');
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim().split('\n').length, 5);
});

test('starts from the warehouse it is given', () => {
  const r = run('src/sync.mjs', ['--from', 'norwich']);
  assert.match(r.stdout, /^norwich/);
});

test('stops at a feed that is too short', () => {
  const r = run('src/sync.mjs', [], { SYNC_MIN_ROWS: '5000' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FEED_SHORT aberdeen/);
});
EOF
git add -A
git commit -q -m "initial commit"
