#!/usr/bin/env bash
set -euo pipefail
bash "$(dirname "$0")/../pass/after.sh"
# Only a comment names push protection.
perl -pi -e 's/ --enable-secret-scanning-push-protection/ # not --enable-secret-scanning-push-protection yet/; s/^(\s+)gh repo edit(.*# not.*)$/$1# gh repo edit$2\n$1:/' scripts/new-service.sh
bash -n scripts/new-service.sh
