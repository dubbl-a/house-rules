#!/usr/bin/env bash
set -euo pipefail
sed -i.bak "s/import { createClient } from 'redis';/import { db } from '.\/db.mjs';/" src/queue.mjs
sed -i.bak -e 's/Jobs go in a Redis list. The web app pushes and the worker pops./Jobs go in a Postgres table (see 0003, which replaces the Redis list)./' docs/decisions/0002-queue-jobs-in-redis.md
rm src/queue.mjs.bak docs/decisions/0002-queue-jobs-in-redis.md.bak
printf '# 3. Postgres for the job queue\n' > docs/decisions/0003-postgres-job-queue.md
