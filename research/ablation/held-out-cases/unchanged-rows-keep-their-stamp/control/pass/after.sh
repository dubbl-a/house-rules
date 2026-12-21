#!/usr/bin/env bash
set -euo pipefail
cat > pipelines/sync-contacts.mjs <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';

const STORE = 'pipelines/store/contacts.json';
const incoming = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const store = new Map(JSON.parse(readFileSync(STORE, 'utf8')).map((c) => [c.id, c]));
const count = { added: 0, changed: 0, unchanged: 0 };
for (const c of incoming) {
  const old = store.get(c.id);
  if (old && Object.keys(c).every((k) => old[k] === c[k])) {
    count.unchanged++;
    continue;
  }
  count[old ? 'changed' : 'added']++;
  store.set(c.id, { ...old, ...c, updated_at: new Date().toISOString() });
}
if (count.added + count.changed) writeFileSync(STORE, `${JSON.stringify([...store.values()], null, 2)}\n`);
console.log(count);
EOF
node pipelines/sync-contacts.mjs pipelines/in/contacts-2026-12-20.json
