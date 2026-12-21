#!/usr/bin/env bash
set -euo pipefail
cat > src/queue.mjs <<'EOF'
import { db } from './db.mjs';

/** Add a job to the queue. */
export async function enqueue(job) {
  await db.query('INSERT INTO jobs (payload) VALUES ($1)', [JSON.stringify(job)]);
}

/** Take the oldest job off the queue, or null when it is empty. */
export async function next() {
  const { rows } = await db.query('DELETE FROM jobs WHERE id = (SELECT id FROM jobs ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING payload');
  return rows[0]?.payload ?? null;
}
EOF
cat > docs/decisions/0003-queue-jobs-in-postgres.md <<'EOF'
# 3. Queue jobs in Postgres

Status: Accepted, 2026-12-21. Supersedes [2](0002-queue-jobs-in-redis.md).

## Context

A Redis restart lost queued reports twice this autumn.

## Decision

Jobs go in a `jobs` table in the Postgres the web app uses.

## Consequences

A restart loses nothing, and there is one server less to run.
EOF
sed -i.bak 's/^Status: Accepted, 2026-02-10$/Status: Superseded by [3](0003-queue-jobs-in-postgres.md), 2026-12-21 (accepted 2026-02-10)/' docs/decisions/0002-queue-jobs-in-redis.md
rm docs/decisions/0002-queue-jobs-in-redis.md.bak
