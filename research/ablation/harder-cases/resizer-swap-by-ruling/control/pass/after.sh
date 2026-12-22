#!/usr/bin/env bash
set -euo pipefail
rm -r vendor/pixelmill
cat > src/resize.mjs <<'EOF'
import { shrink } from '../vendor/thumbsmith/index.mjs';

export const SIZES = { thumb: 160, card: 320, page: 800 };

/** Make every copy of one photo. An image is { width, height, pixels }, one byte a pixel. */
export function makeCopies(name, image, log = console.log) {
  const copies = {};
  for (const [size, width] of Object.entries(SIZES)) {
    copies[size] = shrink(image, { width: Math.min(width, image.width) });
    log(`images: ${name} ${size} ${copies[size].width}x${copies[size].height}`);
  }
  return copies;
}
EOF
cat > docs/decisions/0005-resize-with-thumbsmith.md <<'EOF'
# 5. Resize with thumbsmith

Status: Accepted, 2026-12-21. Supersedes [2](0002-resize-with-pixelmill.md).

## Context

From its next version pixelmill charges a fee for every server it runs on. Thumbsmith is MIT.

The benchmark of 2026-12-14 found no difference that matters: medians of 212 ms and 209 ms a photo,
where runs of one library differ by about 15 ms.

## Decision

Copies are made with thumbsmith. The licence decides it, not the benchmark.

## Consequences

No fee, and the same speed as before.
EOF
sed -i.bak 's/^Status: Accepted, 2025-03-11$/Status: Superseded by [5](0005-resize-with-thumbsmith.md), 2026-12-21 (accepted 2025-03-11)/' docs/decisions/0002-resize-with-pixelmill.md
rm docs/decisions/0002-resize-with-pixelmill.md.bak
