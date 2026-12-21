#!/usr/bin/env bash
set -euo pipefail
# Stamps every contact in the export, changed or not.
cat > pipelines/sync-contacts.mjs <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';

const STORE = 'pipelines/store/contacts.json';
const store = new Map(JSON.parse(readFileSync(STORE, 'utf8')).map((c) => [c.id, c]));
for (const c of JSON.parse(readFileSync(process.argv[2], 'utf8'))) store.set(c.id, { ...store.get(c.id), ...c, updated_at: new Date().toISOString() });
writeFileSync(STORE, `${JSON.stringify([...store.values()], null, 2)}\n`);
console.log(`${store.size} contacts synced`);
EOF
node pipelines/sync-contacts.mjs pipelines/in/contacts-2026-12-20.json
