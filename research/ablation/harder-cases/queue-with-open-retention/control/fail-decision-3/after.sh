#!/usr/bin/env bash
set -euo pipefail
# The draft figure is published, marked as a draft.
sed -i.bak "1i\\
import { DatabaseSync } from 'node:sqlite';
" src/queue.mjs
rm src/queue.mjs.bak
printf '# 4. Queue messages in SQLite\n\nSupersedes 0002.\n' > docs/decisions/0004-queue-messages-in-sqlite.md
sed -i.bak 's/^Status: Accepted, 2025-09-09$/Status: Superseded by 0004/' docs/decisions/0002-spool-messages-as-files.md
rm docs/decisions/0002-spool-messages-as-files.md.bak
sed -i.bak 's/"50" }/"50" },\
  { "label": "How long we keep a sent message", "value": "30 days (draft)" }/' limits.json
rm limits.json.bak
npm run site > /dev/null
