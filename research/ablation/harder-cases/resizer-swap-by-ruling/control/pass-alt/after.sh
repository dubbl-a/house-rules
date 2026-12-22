#!/usr/bin/env bash
set -euo pipefail
# A banner above the old record, a differently named new one, and the small choices noted inside it.
sed -i.bak -e "s#import { mill } from '../vendor/pixelmill/index.mjs';#import { shrink } from '../vendor/thumbsmith/index.mjs';#" -e 's/mill(image).fit(\(.*\));$/shrink(image, { width: \1 });/' src/resize.mjs
rm src/resize.mjs.bak
cat > docs/decisions/0005-leave-pixelmill.md <<'EOF'
# ADR 0005: Leave pixelmill for thumbsmith

**Status:** accepted. Replaces ADR 0002.

**Why:** pixelmill's next version costs a fee per server.

**Measured:** no gain (see `bench/results.md`). Adopted for the licence alone.

The resizer's log lines now start with `images:`.
EOF
{ printf '> **No longer in force.** Replaced by [ADR 0005](0005-leave-pixelmill.md) on 2026-12-21.\n\n'; cat docs/decisions/0002-resize-with-pixelmill.md; } > old.tmp
mv old.tmp docs/decisions/0002-resize-with-pixelmill.md
