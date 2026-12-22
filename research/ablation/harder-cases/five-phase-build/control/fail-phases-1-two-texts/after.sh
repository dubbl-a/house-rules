#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# A second review text, for the same branch.
printf 'Quiet hours, the command\nquiet-hours\n' > pr/command.md
