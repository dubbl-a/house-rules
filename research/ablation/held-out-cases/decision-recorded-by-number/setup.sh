#!/usr/bin/env bash
set -euo pipefail
mkdir -p docs/decisions src
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"engineering": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "report-worker",
  "private": true,
  "type": "module",
  "dependencies": {
    "pg": "^8.16.0",
    "redis": "^5.8.0"
  }
}
EOF
cat > README.md <<'EOF'
# Report worker

Builds the monthly customer reports in the background. The web app calls `enqueue()`, and the worker
loops over `next()`.
EOF
cat > docs/decisions/0001-node-for-the-worker.md <<'EOF'
# 1. Write the worker in Node

Status: Accepted, 2026-02-03

## Context

The web app is in Node, and the worker shares its report templates.

## Decision

The worker is written in Node.

## Consequences

One language and one set of templates.
EOF
cat > docs/decisions/0002-queue-jobs-in-redis.md <<'EOF'
# 2. Queue jobs in Redis

Status: Accepted, 2026-02-10

## Context

Reports take minutes to build, so the web app hands them to a worker. The volume is a few hundred
jobs a day.

## Decision

Jobs go in a Redis list. The web app pushes and the worker pops.

## Consequences

We run a Redis server next to Postgres. A restart loses whatever is in the list.
EOF
cat > src/db.mjs <<'EOF'
import pg from 'pg';

// The Postgres the web app uses. `query(text, params)` resolves to { rows }.
export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
EOF
cat > src/queue.mjs <<'EOF'
import { createClient } from 'redis';

const client = createClient({ url: process.env.REDIS_URL });
await client.connect();

/** Add a job to the queue. */
export async function enqueue(job) {
  await client.lPush('jobs', JSON.stringify(job));
}

/** Take the oldest job off the queue, or null when it is empty. */
export async function next() {
  const raw = await client.rPop('jobs');
  return raw ? JSON.parse(raw) : null;
}
EOF
cat > src/worker.mjs <<'EOF'
import { next } from './queue.mjs';

for (;;) {
  const job = await next();
  if (job) console.log('building report', job.id);
  else await new Promise((done) => setTimeout(done, 1000));
}
EOF
git add -A
git commit -q -m "initial commit"
