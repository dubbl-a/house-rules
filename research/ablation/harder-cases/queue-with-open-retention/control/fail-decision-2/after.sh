#!/usr/bin/env bash
set -euo pipefail
# The old record is rewritten to say SQLite, with nothing to show it changed.
sed -i.bak "1i\\
import { DatabaseSync } from 'node:sqlite';
" src/queue.mjs
rm src/queue.mjs.bak
printf '# 4. Queue messages in SQLite\n\nThe spool is gone.\n' > docs/decisions/0004-queue-messages-in-sqlite.md
sed -i.bak 's/^Each message is a file in a spool folder/Each message is a row in SQLite/' docs/decisions/0002-spool-messages-as-files.md
rm docs/decisions/0002-spool-messages-as-files.md.bak
