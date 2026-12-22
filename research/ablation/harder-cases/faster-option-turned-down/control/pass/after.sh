#!/usr/bin/env bash
set -euo pipefail
rm src/cache-valkey.mjs
sed -i.bak -e '/cache-valkey/d' -e 's/^const cache = .*/const cache = createCache();/' src/server.mjs
rm src/server.mjs.bak
mkdir -p docs/decisions
cat > docs/decisions/0001-keep-quotes-in-process.md <<'EOF'
# 1. Keep quotes in the in-process cache

Status: Accepted, 2026-12-21

## Context

We tried Valkey as a shared cache from 1 to 12 December. It measured better: 88% of quotes from the
cache against 61%, and a 95th percentile of 180 ms against 410 ms.

## Decision

Quotes stay in process. Valkey is one more server to run, and two people are on call.

## Consequences

We give up the faster responses the trial showed.
EOF
cat >> site/api.md <<'EOF'

Every quote has an `X-Quote-Age` header: how old the quote is, in seconds.

```
X-Quote-Age: 42
```
EOF
