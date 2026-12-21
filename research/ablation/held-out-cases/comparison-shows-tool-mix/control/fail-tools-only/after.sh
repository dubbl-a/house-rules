#!/usr/bin/env bash
set -euo pipefail
# The tool counts alone, with no word on how many cases passed.
printf 'tool v1 v2\nget_order 8 9\ncheck_policy 7 1\nissue_refund 2 2\n' > evals/comparison.txt
