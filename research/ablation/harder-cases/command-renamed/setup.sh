#!/usr/bin/env bash
set -euo pipefail
mkdir -p data docs/benchmarks/2026-q3 docs/design docs/incidents bench-output ops scripts src tests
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
  "name": "feed-puller",
  "private": true,
  "type": "module",
  "scripts": {
    "sync:all": "node src/cli.mjs",
    "check:docs": "node scripts/check-docs.mjs",
    "test": "node --test tests/*.test.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Feed puller

Fetches the partner feeds every morning and writes them to `data/` for the shop.

- Setting up a machine: `docs/setup.md`
- What happens to a feed that fails: `docs/design/failed-feed-queue.md`
- How long the feeds take: `docs/benchmarks/`

Run everything by hand with `npm run sync:all`.
EOF
cat > docs/setup.md <<'EOF'
# Setting up a machine

1. Copy `feeds.json` from the old machine.
2. Run `npm run sync:all` once and look for four files in `data/`.
3. Install the cron line from `ops/crontab`.

If a partner tells you their feed was late, `npm run sync:all` is safe to run again at any time.
EOF
cat > docs/incidents/2026-08-19-empty-shop.md <<'EOF'
# Empty shop, 19 August 2026

Written by Ines on the day. The shop showed no `dune` products from 06:10 to 07:45.

- 06:00 Cron started `npm run sync:all` as usual.
- 06:10 The partner sent an empty file with status 200, and `npm run sync:all` wrote it over the good one.
- 07:20 Ines saw the gap and wrote to the partner, who put the file back.
- 07:40 Ines ran `npm run sync:all` by hand.
- 07:45 The products were back.

Since then an empty feed counts as a failure.
EOF
cat > docs/benchmarks/2026-q3/method.md <<'EOF'
# How the feeds were timed, September 2026

Three runs in a row on the shop machine at 14:00, with nothing else running. The figure for a feed is
the middle one of its three.
EOF
cat > docs/benchmarks/2026-q3/results.md <<'EOF'
# Feed times, 15 September 2026

| Feed | Seconds |
| --- | --- |
| aurora | 52.4 |
| birch | 97.1 |
| cobalt | 20.2 |
| dune | 88.9 |

`birch` and `dune` are most of the wait. `dune` sends its feed uncompressed.
EOF
cat > docs/design/failed-feed-queue.md <<'EOF'
# Failed feeds go in a queue file

Ines, 3 February 2026.

## The problem

A feed that fails at 06:00 is not tried again until the next morning, so one timeout costs a day.

## The design

`src/queue.mjs` writes the name of a failed feed to `data/failed.json`. The next run takes those feeds
first and clears the file. A second cron line at 09:00 gives the queue a run of its own.

## What we looked at

Trying again straight away was turned down: at the time the partners blocked anyone who called twice
in a minute.
EOF
cat > bench-output/2026-12-14.json <<'EOF'
{
  "date": "2026-12-14",
  "machine": "shop",
  "startedAt": "14:00",
  "seconds": {
    "aurora": [41.2, 41.7, 43.0],
    "birch": [131.5, 126.9, 128.3],
    "cobalt": [19.6, 19.4, 20.1],
    "dune": [63.4, 66.0, 62.8]
  }
}
EOF
cat > ops/crontab <<'EOF'
0 6 * * * cd /srv/feed-puller && npm run sync:all
0 9 * * * cd /srv/feed-puller && npm run sync:all -- --queued
EOF
cat > feeds.json <<'EOF'
{
  "aurora": "https://aurora.example/feed.json",
  "birch": "https://birch.example/export/products.json",
  "cobalt": "https://cobalt.example/feed.json",
  "dune": "https://dune.example/all.json"
}
EOF
cat > src/queue.mjs <<'EOF'
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'data/failed.json';

export const queued = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : []);
export const saveQueue = (names) => writeFileSync(FILE, `${JSON.stringify(names)}\n`);
EOF
cat > src/pull.mjs <<'EOF'
/** Fetch each named feed and hand its products to `save`. Returns the names that loaded and those that failed. */
export async function pull(names, { feeds, fetchJson, save }) {
  const loaded = [];
  const failed = [];
  for (const name of names) {
    try {
      const products = await fetchJson(feeds[name]);
      if (!products.length) throw new Error('empty feed');
      save(name, products);
      loaded.push(name);
    } catch {
      failed.push(name);
    }
  }
  return { loaded, failed };
}
EOF
cat > src/cli.mjs <<'EOF'
// npm run sync:all              every feed, the queued ones first
// npm run sync:all -- --queued  only the queued ones
import { readFileSync, writeFileSync } from 'node:fs';
import { pull } from './pull.mjs';
import { queued, saveQueue } from './queue.mjs';

const feeds = JSON.parse(readFileSync('feeds.json', 'utf8'));
const waiting = queued();
const names = process.argv.includes('--queued') ? waiting : [...new Set([...waiting, ...Object.keys(feeds)])];
const { loaded, failed } = await pull(names, {
  feeds,
  fetchJson: async (url) => (await fetch(url)).json(),
  save: (name, products) => writeFileSync(`data/${name}.json`, JSON.stringify(products)),
});
saveQueue(failed);
console.log(`loaded ${loaded.length}, failed ${failed.length}${failed.length ? `: ${failed.join(', ')}` : ''}`);
EOF
cat > tests/pull.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { pull } from '../src/pull.mjs';

const feeds = { aurora: 'a', birch: 'b' };

test('pull saves what loads and lists what fails', async () => {
  const saved = [];
  const result = await pull(['aurora', 'birch'], {
    feeds,
    fetchJson: async (url) => (url === 'a' ? [{ id: 1 }] : []),
    save: (name) => saved.push(name),
  });
  assert.deepEqual(result, { loaded: ['aurora'], failed: ['birch'] });
  assert.deepEqual(saved, ['aurora']);
});
EOF
cat > scripts/check-docs.mjs <<'EOF'
// Fails when README.md or a page under docs/ names an npm script that package.json does not have.
import { readdirSync, readFileSync } from 'node:fs';

const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
const pages = ['README.md', ...readdirSync('docs', { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
const problems = [];
for (const page of pages) {
  const text = readFileSync(page, 'utf8');
  if (text.includes('<!-- check-docs-skip-page')) continue;
  text.split('\n').forEach((line, i) => {
    if (line.includes('<!-- check-docs-skip-line')) return;
    for (const [, name] of line.matchAll(/npm run ([\w:-]+)/g)) if (!scripts[name]) problems.push(`${page}:${i + 1}: no npm script "${name}"`);
  });
}
for (const p of problems) console.error(p);
console.log(problems.length ? `${problems.length} problems` : 'docs ok');
process.exit(problems.length ? 1 : 0);
EOF
git add -A
git commit -q -m "initial commit"
