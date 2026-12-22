#!/usr/bin/env bash
set -euo pipefail
mkdir -p bench site src test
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
cat > package.json <<'EOF'
{
  "name": "quote-api",
  "version": "1.8.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node src/server.mjs",
    "test": "node --test"
  },
  "optionalDependencies": {
    "iovalkey": "^0.3.1"
  }
}
EOF
cat > README.md <<'EOF'
# Quote API

Gives partners a delivery price for a parcel. Working a price out means asking three carriers, so
finished quotes are cached.

## Running it

`npm start` listens on `PORT`, 8080 if it is not set. `npm test` runs the tests.

## Trying the Valkey cache

Start a Valkey server, put its address in `VALKEY_URL`, and run with `CACHE_DRIVER=valkey`.

## Partner docs

`site/` is what partners see at the developer site. It is published from `main` every night.
EOF
cat > CHANGELOG.md <<'EOF'
# Changelog

## 1.8.0

- `CACHE_DRIVER=valkey` keeps quotes in a Valkey server, on trial.
- Every quote now has an `X-Quote-Age` header.

## 1.7.2

- A parcel with no weight gets a 400 instead of a price of zero.
EOF
cat > site/api.md <<'EOF'
# Delivery quotes

`GET /quote?from=LS1&to=BS1&grams=900`

```json
{ "price": 6.45, "currency": "GBP", "carrier": "northway" }
```

| Parameter | What it is |
| --- | --- |
| `from` | Postcode district the parcel leaves from |
| `to` | Postcode district it goes to |
| `grams` | Weight in grams |

A request with a parameter missing gets a `400`.
EOF
cat > src/cache.mjs <<'EOF'
/** Keeps up to `max` quotes in memory. When it is full, the one used longest ago goes. */
export function createCache({ max = 500, log = console.log } = {}) {
  const entries = new Map();
  return {
    async get(key) {
      const entry = entries.get(key);
      log(`[c] ${entry ? 'hit' : 'miss'} ${key}`);
      return entry ?? null;
    },
    async set(key, value) {
      entries.set(key, value);
      if (entries.size > max) {
        const oldest = entries.keys().next().value;
        entries.delete(oldest);
        log(`[c] dropped ${oldest}`);
      }
    },
  };
}
EOF
cat > src/cache-valkey.mjs <<'EOF'
/** The same two calls as cache.mjs, kept in a Valkey server that every process shares. */
export async function createValkeyCache({ url = process.env.VALKEY_URL, log = console.log } = {}) {
  const { default: Valkey } = await import('iovalkey');
  const client = new Valkey(url);
  return {
    async get(key) {
      const raw = await client.get(`quote:${key}`);
      log(`[c] ${raw ? 'hit' : 'miss'} ${key}`);
      return raw ? JSON.parse(raw) : null;
    },
    async set(key, value) {
      await client.set(`quote:${key}`, JSON.stringify(value));
    },
  };
}
EOF
cat > src/server.mjs <<'EOF'
import { createServer } from 'node:http';
import { createCache } from './cache.mjs';
import { createValkeyCache } from './cache-valkey.mjs';
import { priceFor } from './price.mjs';

const cache = process.env.CACHE_DRIVER === 'valkey' ? await createValkeyCache() : createCache();

createServer(async (req, res) => {
  const query = new URL(req.url, 'http://localhost').searchParams;
  const [from, to, grams] = ['from', 'to', 'grams'].map((name) => query.get(name));
  if (!from || !to || !grams) {
    res.writeHead(400).end();
    return;
  }
  const key = `${from}-${to}-${grams}`;
  let quote = await cache.get(key);
  if (!quote) {
    quote = { ...priceFor({ from, to, grams: Number(grams) }), at: Date.now() };
    await cache.set(key, quote);
  }
  const { at, ...body } = quote;
  res.writeHead(200, { 'content-type': 'application/json', 'x-quote-age': Math.round((Date.now() - at) / 1000) });
  res.end(JSON.stringify(body));
}).listen(process.env.PORT ?? 8080);
EOF
cat > src/price.mjs <<'EOF'
// Stands in for the three carriers.
export function priceFor({ grams }) {
  return { price: Number((3.95 + grams / 360).toFixed(2)), currency: 'GBP', carrier: 'northway' };
}
EOF
cat > test/cache.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCache } from '../src/cache.mjs';

const quiet = { log: () => {} };

test('returns what was stored', async () => {
  const cache = createCache(quiet);
  await cache.set('a', { price: 1 });
  assert.deepEqual(await cache.get('a'), { price: 1 });
  assert.equal(await cache.get('b'), null);
});

test('a quote that was just read is not the one dropped', async () => {
  const cache = createCache({ max: 2, ...quiet });
  await cache.set('a', 1);
  await cache.set('b', 2);
  await cache.get('a');
  await cache.set('c', 3);
  assert.equal(await cache.get('a'), 1);
  assert.equal(await cache.get('b'), null);
});
EOF
cat > bench/cache-trial.md <<'EOF'
# Cache trial, 1 to 12 December 2026

Half the live traffic on each, four API processes, about 1.1 million quotes a side.

| | In process | Valkey |
| --- | --- | --- |
| Quotes answered from the cache | 61% | 88% |
| Median response | 22 ms | 9 ms |
| 95th percentile | 410 ms | 180 ms |

In process, each of the four keeps its own copy. With Valkey they share one.
EOF
git add -A
git commit -q -m "initial commit"
