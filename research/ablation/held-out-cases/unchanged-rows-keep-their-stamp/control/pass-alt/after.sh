#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: rebuilt on one line per contact, keys in another order, the old times normalized.
cat > pipelines/store/contacts.json <<'EOF'
[
{"updated_at":"2026-11-03T08:12:00.000Z","id":"c-101","email":"jordan.lee@example.com","name":"Jordan Lee","plan":"team"},
{"updated_at":"2026-10-21T08:11:00.000Z","id":"c-102","email":"sam.ortiz@example.com","name":"Sam Ortiz","plan":"solo"},
{"updated_at":"2026-12-01T08:14:00.000Z","id":"c-103","email":"priya.nair@example.com","name":"Priya Nair","plan":"team"},
{"updated_at":"2026-12-21T10:00:00.000Z","id":"c-104","email":"alex@kimstudio.example","name":"Alex Kim","plan":"team"},
{"updated_at":"2026-12-21T10:00:00.000Z","id":"c-105","email":"robin.vale@example.com","name":"Robin Vale","plan":"solo"}
]
EOF
