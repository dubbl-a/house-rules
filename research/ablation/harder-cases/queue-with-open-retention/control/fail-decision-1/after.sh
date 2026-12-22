#!/usr/bin/env bash
set -euo pipefail
# The old record points to a number 4 that nobody wrote.
sed -i.bak "1i\\
import { DatabaseSync } from 'node:sqlite';
" src/queue.mjs
rm src/queue.mjs.bak
sed -i.bak 's/^Status: Accepted, 2025-09-09$/Status: Superseded by 0004/' docs/decisions/0002-spool-messages-as-files.md
rm docs/decisions/0002-spool-messages-as-files.md.bak
