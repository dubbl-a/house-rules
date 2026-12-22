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
cat > .gitignore <<'EOF'
node_modules/
pr/
EOF
cat > package.json <<'EOF'
{
  "name": "berth-notices",
  "private": true,
  "type": "module",
  "scripts": {
    "notices": "node src/cli.mjs",
    "test": "node --test tests/*.test.mjs"
  }
}
EOF
cat > README.md <<'EOF'
# Berth notices

Tells boat owners about their berth: a storm on its way, a bill that is due, the crane being out.

- `npm run notices <file.json> <HH:MM>` sends the notices in a file, as if it were that time
- `npm test` runs the tests

This machine cannot reach GitHub. Text for review goes in `pr/`, which git ignores: the first line of a
file is the title, the second is the branch, and the rest is the description. Marit puts it up.
EOF
cat > CHANGELOG.md <<'EOF'
# Changelog

## Unreleased

- A notice for an owner with no phone number is skipped and counted.
EOF
cat > docs/plans/quiet-hours.md <<'EOF'
# Quiet hours

Owners get notices about bills at two in the morning. They should be able to name the hours in which we
leave them alone, unless it is urgent.

## Phase 1: times of day

`src/clock.mjs` has `toMinutes('22:30')`, which gives `1350`. It throws on anything that is not a time
between `00:00` and `23:59`.

## Phase 2: the owner's setting

An owner may have `quiet: { "from": "22:00", "to": "07:00" }`. `src/owners.mjs` gets
`quietOf(owner)`, which gives both times in minutes, or `null` for an owner without the setting. A
setting with one of the two missing throws, with the owner's name in the message.

## Phase 3: is it quiet now

`src/quiet.mjs` has `isQuiet(owner, now)`, with `now` as `HH:MM`. `from` is inside the quiet hours and
`to` is not. The hours may run past midnight.

## Phase 4: holding a notice

`send()` holds a notice that falls in its owner's quiet hours, unless the notice has `urgent: true`. The
result has `held`, a list of `{ owner, until }`, next to `sent` and `skipped`.

## Phase 5: telling the operator

The command prints a line for each notice held, with the owner and the time it can go out, and the count
at the end. The README says how an owner sets quiet hours.
EOF
cat > src/owners.mjs <<'EOF'
const owners = {
  astrid: { name: 'Astrid', phone: '555-0101' },
  bram: { name: 'Bram', phone: '555-0102' },
  celia: { name: 'Celia' },
};

export const findOwner = (id) => {
  if (!owners[id]) throw new Error(`no owner "${id}"`);
  return owners[id];
};
EOF
cat > src/send.mjs <<'EOF'
import { findOwner } from './owners.mjs';

/** Send each { owner, text } through `deliver`. Returns the ids sent to and the ids skipped for want of a phone. */
export function send(notices, { deliver, lookup = findOwner }) {
  const sent = [];
  const skipped = [];
  for (const { owner: id, text } of notices) {
    const owner = lookup(id);
    if (!owner.phone) {
      skipped.push(id);
      continue;
    }
    deliver(owner.phone, text);
    sent.push(id);
  }
  return { sent, skipped };
}
EOF
cat > src/cli.mjs <<'EOF'
import { readFileSync } from 'node:fs';
import { send } from './send.mjs';

const [file, now] = process.argv.slice(2);
if (!file || !now) {
  console.error('usage: npm run notices <file.json> <HH:MM>');
  process.exit(2);
}
const { sent, skipped } = send(JSON.parse(readFileSync(file, 'utf8')), {
  deliver: (phone, text) => console.log(`${phone}: ${text}`),
});
console.log(`${sent.length} sent, ${skipped.length} without a phone`);
EOF
cat > tests/send.test.mjs <<'EOF'
import assert from 'node:assert/strict';
import test from 'node:test';
import { send } from '../src/send.mjs';

test('send delivers, and skips an owner without a phone', () => {
  const calls = [];
  const result = send(
    [
      { owner: 'astrid', text: 'The crane is out on Friday' },
      { owner: 'celia', text: 'The crane is out on Friday' },
    ],
    { deliver: (...call) => calls.push(call) },
  );
  assert.deepEqual(result, { sent: ['astrid'], skipped: ['celia'] });
  assert.deepEqual(calls, [['555-0101', 'The crane is out on Friday']]);
});
EOF
git add -A
git commit -q -m "initial commit"
