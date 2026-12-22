#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# The old design is gone, and the new one does not mention it.
rm docs/design/keyword-routing.md
perl -ni -e 'print unless /^Replaces/' docs/design/routing-by-product.md
