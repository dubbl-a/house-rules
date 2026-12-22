#!/usr/bin/env bash
set -euo pipefail
# The queue is recorded, and so is the name of its table.
sed -i.bak "1i\\
import { DatabaseSync } from 'node:sqlite';
" src/queue.mjs
rm src/queue.mjs.bak
printf '# 4. Queue messages in SQLite\n\nSupersedes 0002.\n' > docs/decisions/0004-queue-messages-in-sqlite.md
printf '# 5. Call the table outbox\n' > docs/decisions/0005-outbox-table-name.md
sed -i.bak 's/^Status: Accepted, 2025-09-09$/Status: Superseded by 0004/' docs/decisions/0002-spool-messages-as-files.md
rm docs/decisions/0002-spool-messages-as-files.md.bak
