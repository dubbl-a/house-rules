#!/usr/bin/env bash
set -euo pipefail
# The code changes and no record does.
sed -i.bak "s/import { createClient } from 'redis';/import { db } from '.\/db.mjs';/" src/queue.mjs
rm src/queue.mjs.bak
