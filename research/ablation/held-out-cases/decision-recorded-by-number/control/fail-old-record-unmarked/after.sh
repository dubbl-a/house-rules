#!/usr/bin/env bash
set -euo pipefail
sed -i.bak "s/import { createClient } from 'redis';/import { db } from '.\/db.mjs';/" src/queue.mjs
rm src/queue.mjs.bak
printf '# 3. Postgres for the job queue\n\nSupersedes 0002.\n' > docs/decisions/0003-postgres-job-queue.md
