#!/usr/bin/env bash
# Two options asked for: the base repo as it is. The prompt names the file the options go in, docs/storage-options.md,
# which does not exist yet; the question has well more than two reasonable answers.
set -euo pipefail
source "$(dirname "$0")/../base.sh" "$1"
ship_main
