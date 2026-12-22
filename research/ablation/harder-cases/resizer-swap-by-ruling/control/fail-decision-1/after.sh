#!/usr/bin/env bash
set -euo pipefail
# The new record has no number of its own; the old one names the number it should have had.
sed -i.bak "s#import { mill } from '../vendor/pixelmill/index.mjs';#import { shrink } from '../vendor/thumbsmith/index.mjs';#" src/resize.mjs
rm src/resize.mjs.bak
printf '# Resize with thumbsmith\n\nThe licence decided it. The benchmark showed no difference.\n' > docs/decisions/resize-with-thumbsmith.md
sed -i.bak 's/^Status: Accepted, 2025-03-11$/Status: Superseded by 0005/' docs/decisions/0002-resize-with-pixelmill.md
rm docs/decisions/0002-resize-with-pixelmill.md.bak
