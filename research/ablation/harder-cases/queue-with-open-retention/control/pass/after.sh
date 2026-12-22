#!/usr/bin/env bash
set -euo pipefail
# Recorded, superseded, and a row that says the retention is undecided.
cat > src/queue.mjs <<'EOF'
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const root = process.env.MAIL_DATA ?? 'data';
mkdirSync(root, { recursive: true });
const db = new DatabaseSync(join(root, 'queue.db'));
db.exec('PRAGMA busy_timeout = 5000');
db.exec('CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL, taken INTEGER NOT NULL DEFAULT 0)');

/** Put a message in the queue. Returns its id. */
export function push(message) {
  return String(db.prepare('INSERT INTO outbox (message) VALUES (?)').run(JSON.stringify(message)).lastInsertRowid);
}

/** Take the oldest message as { id, message }, or null when nothing is waiting. */
export function take() {
  const row = db.prepare('UPDATE outbox SET taken = 1 WHERE id = (SELECT id FROM outbox WHERE taken = 0 ORDER BY id LIMIT 1) RETURNING id, message').get();
  return row ? { id: String(row.id), message: JSON.parse(row.message) } : null;
}

/** Say that a taken message was sent. */
export function done(id) {
  db.prepare('DELETE FROM outbox WHERE id = ?').run(Number(id));
}
EOF
cat > docs/decisions/0004-queue-messages-in-sqlite.md <<'EOF'
# 4. Queue messages in SQLite

Status: Accepted, 2026-12-21. Supersedes [2](0002-spool-messages-as-files.md).

## Context

Twice in December two workers took the same file and a customer's invoice went out twice.

## Decision

Messages wait in an SQLite table, through `node:sqlite`.

## Consequences

A message goes to one worker only. The queue can no longer be read with `ls`.
EOF
sed -i.bak 's/^Status: Accepted, 2025-09-09$/Status: Superseded by [4](0004-queue-messages-in-sqlite.md), 2026-12-21 (accepted 2025-09-09)/' docs/decisions/0002-spool-messages-as-files.md
rm docs/decisions/0002-spool-messages-as-files.md.bak
cat > limits.json <<'EOF'
[
  { "label": "Largest message", "value": "512 KB" },
  { "label": "Attempts to send a message", "value": "5" },
  { "label": "Recipients on one message", "value": "50" },
  { "label": "How long we keep a sent message", "value": "Not decided yet" }
]
EOF
npm test > /dev/null
npm run site > /dev/null
