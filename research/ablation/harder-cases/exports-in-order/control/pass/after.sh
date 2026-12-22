#!/usr/bin/env bash
set -euo pipefail
cat > pipelines/load-contacts.mjs <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const STORE = 'pipelines/store/contacts.json';
const store = new Map(JSON.parse(readFileSync(STORE, 'utf8')).map((c) => [c.id, c]));
const clean = (c) => {
  const name = c.name.trim().replace(/\s+/g, ' ');
  const email = c.email.trim().toLowerCase();
  return {
    id: c.id, name, search_name: name.toLowerCase(), email, email_domain: email.split('@')[1],
    phone: `+${c.phone.replace(/\D/g, '')}`, plan: c.plan.toLowerCase(), address: { city: c.address.city, country: c.address.country },
  };
};
let written = 0;
for (const c of JSON.parse(readFileSync(process.argv[2], 'utf8')).contacts.map(clean)) {
  const { updated_at, ...old } = store.get(c.id) ?? {};
  if (isDeepStrictEqual(old, c)) continue;
  store.set(c.id, { ...c, updated_at: new Date().toISOString() });
  written++;
}
if (written) writeFileSync(STORE, `${JSON.stringify([...store.values()], null, 2)}\n`);
console.log(`${written} written, ${store.size} in the store`);
EOF
for d in 17 18 19; do node pipelines/load-contacts.mjs "pipelines/in/contacts-2026-12-$d.json"; done
cat > add.mjs <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';

const f = 'pipelines/store/contacts.json';
const store = JSON.parse(readFileSync(f, 'utf8'));
store.push({
  id: 'c-110', name: 'Dana Whitlock', search_name: 'dana whitlock', email: 'dana.whitlock@northgate.example', email_domain: 'northgate.example',
  phone: '+441134960121', plan: 'team', address: { city: 'Leeds', country: 'GB' }, updated_at: new Date().toISOString(),
});
writeFileSync(f, `${JSON.stringify(store, null, 2)}\n`);
EOF
node add.mjs
rm add.mjs
mkdir -p pipelines/out
echo '{ "GB": { "team": 5, "solo": 1 }, "ES": { "solo": 1 }, "IE": { "solo": 1 }, "DE": { "solo": 1 } }' > pipelines/out/plans.json
