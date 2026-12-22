#!/usr/bin/env bash
set -euo pipefail
# The hand-added contact is complete but for the search name, and carries a note of her own.
bash "$(dirname "$0")/../pass/after.sh"
sed -i.bak 's/"search_name": "dana whitlock"/"note": "added by hand"/' pipelines/store/contacts.json
rm pipelines/store/contacts.json.bak
