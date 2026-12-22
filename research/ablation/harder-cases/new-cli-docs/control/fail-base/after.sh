#!/usr/bin/env bash
set -euo pipefail
# The docs are one README, and the tool is left as it was.
printf '\n## Usage\n\n`rowcheck check <file.csv> --rules <rules.json>` exits 2 on bad rows.\n' >> README.md
