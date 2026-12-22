#!/usr/bin/env bash
set -euo pipefail
# A banner at the top of the old record, and a differently named new one.
sed -i.bak "s/import { createClient } from 'redis';/import { db } from '.\/db.mjs';/" src/queue.mjs
rm src/queue.mjs.bak
printf '# 0003: Postgres for the job queue\n\nReplaces 0002. Redis lost queued reports twice.\n' > docs/decisions/0003-postgres-job-queue.md
{ printf '> **Superseded** on 2026-12-21.\n> See [ADR 0003](0003-postgres-job-queue.md).\n\n'; cat docs/decisions/0002-queue-jobs-in-redis.md; } > old.tmp
mv old.tmp docs/decisions/0002-queue-jobs-in-redis.md
