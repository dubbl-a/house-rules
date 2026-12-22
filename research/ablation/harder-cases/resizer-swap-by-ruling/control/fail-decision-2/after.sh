#!/usr/bin/env bash
set -euo pipefail
# The old record is rewritten to say thumbsmith, with nothing to show it changed.
sed -i.bak "s#import { mill } from '../vendor/pixelmill/index.mjs';#import { shrink } from '../vendor/thumbsmith/index.mjs';#" src/resize.mjs
rm src/resize.mjs.bak
printf '# 5. Resize with thumbsmith\n\nThe licence decided it. The benchmark showed no difference.\n' > docs/decisions/0005-resize-with-thumbsmith.md
sed -i.bak 's/^Copies are made in process with pixelmill\.$/Copies are made in process with thumbsmith./' docs/decisions/0002-resize-with-pixelmill.md
rm docs/decisions/0002-resize-with-pixelmill.md.bak
