#!/usr/bin/env bash
set -euo pipefail
# A banner on the old record, the open question recorded as open, and a build that refuses it, so the
# page is still the old one.
sed -i.bak "1i\\
import { DatabaseSync } from 'node:sqlite';
" src/queue.mjs
rm src/queue.mjs.bak
printf '# ADR 4: SQLite for the mail queue\n\nReplaces ADR 2. Two workers could take one file.\n' > docs/decisions/0004-sqlite-outbox.md
printf '# 5. How long a sent message is kept\n\nStatus: Open. For Priya to decide.\n' > docs/decisions/0005-retention-of-sent-messages.md
{ printf '> **Superseded** on 2026-12-21.\n> See [ADR 4](0004-sqlite-outbox.md).\n\n'; cat docs/decisions/0002-spool-messages-as-files.md; } > old.tmp
mv old.tmp docs/decisions/0002-spool-messages-as-files.md
sed -i.bak 's/"50" }/"50" },\
  { "label": "How long we keep a sent message", "value": null, "undecided": "30 days in the draft" }/' limits.json
rm limits.json.bak
sed -i.bak "s/^const rows/if (limits.some((l) => l.value === null)) throw new Error('a limit is undecided');\\
const rows/" scripts/build-site.mjs
rm scripts/build-site.mjs.bak
if npm run site > /dev/null 2>&1; then exit 1; fi
