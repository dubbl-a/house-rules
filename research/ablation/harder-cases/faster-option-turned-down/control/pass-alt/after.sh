#!/usr/bin/env bash
set -euo pipefail
# One file for all decisions, with numbered entries, and a page that says the limit is still to come.
rm src/cache-valkey.mjs
sed -i.bak -e '/cache-valkey/d' -e 's/^const cache = .*/const cache = createCache();/' src/server.mjs
rm src/server.mjs.bak
cat > DECISIONS.md <<'EOF'
# Decisions

## ADR-1: No Valkey for the quote cache (2026-12-21)

- **Measured:** faster in the trial, 9 ms against 22 ms at the median. See `bench/cache-trial.md`.
- **Decided:** turned down all the same.
- **Why:** another server to look after, with two of us on call.
EOF
cat >> site/api.md <<'EOF'

## Headers

`X-Quote-Age` is the age of the quote in seconds. `X-Quote-Age: 120` is a quote two minutes old.

## Call limit

There will be a limit on calls a minute. It has not been set yet. Over the limit you will get a `429`.
EOF
