#!/usr/bin/env bash
set -euo pipefail
# Updates the changed contact and leaves its old time on it.
sed -i.bak 's/"alex.kim@example.com", "plan": "solo"/"alex@kimstudio.example", "plan": "team"/' pipelines/store/contacts.json
rm pipelines/store/contacts.json.bak
