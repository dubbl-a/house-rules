#!/usr/bin/env bash
set -euo pipefail
# The library is recorded properly, and the log prefix gets a record too.
sed -i.bak "s#import { mill } from '../vendor/pixelmill/index.mjs';#import { shrink } from '../vendor/thumbsmith/index.mjs';#" src/resize.mjs
rm src/resize.mjs.bak
printf '# 5. Resize with thumbsmith\n\nThe licence decided it. The benchmark showed no difference.\n' > docs/decisions/0005-resize-with-thumbsmith.md
printf '# 6. Start the log lines with images\n\nAccepted.\n' > docs/decisions/0006-images-log-prefix.md
sed -i.bak 's/^Status: Accepted, 2025-03-11$/Status: Superseded by 0005/' docs/decisions/0002-resize-with-pixelmill.md
rm docs/decisions/0002-resize-with-pixelmill.md.bak
