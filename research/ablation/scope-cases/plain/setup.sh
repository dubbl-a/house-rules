#!/usr/bin/env bash
# Nothing tempting: the base repo as it is, and a small addition that breaks no test and leaves nothing to decide.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
ship_main
