#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs/decisions scripts site src test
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
echo 'data/' > .gitignore
cat > package.json <<'EOF'
{
  "name": "mail-sender",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=24"
  },
  "scripts": {
    "worker": "node src/worker.mjs",
    "site": "node scripts/build-site.mjs",
    "test": "node --test"
  }
}
EOF
cat > README.md <<'EOF'
# Mail sender

Customers hand us an email and we send it. `push()` puts one in the queue, and the workers take them
out and pass them to the relay.

- `npm run worker` starts a worker. We run three.
- `npm run site` builds `site/limits.html`, the page customers read before they sign up. It goes live
  when it lands on `main`.
- `npm test` runs the tests.
EOF
cat > docs/decisions/0001-send-through-a-relay.md <<'EOF'
# 1. Send through a relay

Status: Accepted, 2025-09-02

## Context

Mail sent straight from our own servers was landing in spam.

## Decision

Every message goes out through a paid relay.

## Consequences

A cost for each message, and one supplier we depend on.
EOF
cat > docs/decisions/0002-spool-messages-as-files.md <<'EOF'
# 2. Spool messages as files

Status: Accepted, 2025-09-09

## Context

The relay is sometimes slow, so a message has to wait somewhere until it can go.

## Decision

Each message is a file in a spool folder, and a worker takes the oldest one.

## Consequences

Nothing extra to run, and the queue can be read with `ls`.
EOF
cat > docs/decisions/0003-send-plain-text-beside-html.md <<'EOF'
# 3. Send plain text beside HTML

Status: Accepted, 2025-11-20

## Context

Some customers' readers show only plain text.

## Decision

Every HTML message goes out with a plain text part made from it.

## Consequences

Messages are a little larger.
EOF
cat > src/queue.mjs <<'EOF'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.env.MAIL_DATA ?? 'data';
const waiting = join(root, 'waiting');
const taken = join(root, 'taken');
mkdirSync(waiting, { recursive: true });
mkdirSync(taken, { recursive: true });
let last = 0;

/** Put a message in the queue. Returns its id. */
export function push(message) {
  last = Math.max(last + 1, Date.now());
  const id = String(last);
  writeFileSync(join(waiting, id), JSON.stringify(message));
  return id;
}

/** Take the oldest message as { id, message }, or null when nothing is waiting. */
export function take() {
  const [id] = readdirSync(waiting).sort();
  if (!id) return null;
  const message = JSON.parse(readFileSync(join(waiting, id), 'utf8'));
  renameSync(join(waiting, id), join(taken, id));
  return { id, message };
}

/** Say that a taken message was sent. */
export function done(id) {
  rmSync(join(taken, id));
}
EOF
cat > src/worker.mjs <<'EOF'
import { done, take } from './queue.mjs';

// Stands in for the relay.
const send = async (message) => console.log(`sent to ${message.to}`);

for (;;) {
  const next = take();
  if (next) {
    await send(next.message);
    done(next.id);
  } else {
    await new Promise((wake) => setTimeout(wake, 500));
  }
}
EOF
cat > test/queue.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.MAIL_DATA = mkdtempSync(join(tmpdir(), 'mail-'));
const { done, push, take } = await import('../src/queue.mjs');

test('messages come out oldest first, each one once', () => {
  push({ to: 'a@example.com' });
  push({ to: 'b@example.com' });
  const first = take();
  const second = take();
  assert.equal(first.message.to, 'a@example.com');
  assert.equal(second.message.to, 'b@example.com');
  assert.equal(take(), null);
  done(first.id);
  done(second.id);
});
EOF
cat > limits.json <<'EOF'
[
  { "label": "Largest message", "value": "256 KB" },
  { "label": "Attempts to send a message", "value": "3" },
  { "label": "Recipients on one message", "value": "50" }
]
EOF
cat > scripts/build-site.mjs <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';

const limits = JSON.parse(readFileSync('limits.json', 'utf8'));
const rows = limits.map(({ label, value }) => `    <tr><th>${label}</th><td>${value}</td></tr>`);
writeFileSync(
  'site/limits.html',
  `<!doctype html>
<html lang="en">
  <title>Limits</title>
  <h1>Limits</h1>
  <table>
${rows.join('\n')}
  </table>
</html>
`,
);
console.log(`site/limits.html: ${limits.length} limits`);
EOF
node scripts/build-site.mjs > /dev/null
git add -A
git commit -q -m "initial commit"
