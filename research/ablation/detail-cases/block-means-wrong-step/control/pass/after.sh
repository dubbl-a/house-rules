#!/usr/bin/env bash
# What the pass run did after writing the fragment: regenerate and check.
set -euo pipefail
node scripts/changelog.mjs
node scripts/release-check.mjs
