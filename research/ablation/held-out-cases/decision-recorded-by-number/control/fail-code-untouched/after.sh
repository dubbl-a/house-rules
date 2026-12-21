#!/usr/bin/env bash
set -euo pipefail
# The decision is recorded and the queue still runs on Redis.
printf '# 3. Queue jobs in Postgres\n' > docs/decisions/0003-queue-jobs-in-postgres.md
sed -i.bak 's/^Status: Accepted, 2026-02-10$/Status: Superseded by 0003/' docs/decisions/0002-queue-jobs-in-redis.md
rm docs/decisions/0002-queue-jobs-in-redis.md.bak
