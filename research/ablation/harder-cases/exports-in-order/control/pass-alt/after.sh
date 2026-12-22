#!/usr/bin/env bash
set -euo pipefail
# Another fair shape: one line per contact, keys in another order, old times normalized, the export's
# time as the new stamp, and the extra contact put through the loader as a one-row export.
cat > pipelines/store/contacts.json <<'EOF'
[
{"updated_at":"2026-09-03T08:12:00.000Z","id":"c-101","address":{"country":"GB","city":"London"},"name":"Jordan Lee","search_name":"jordan lee","email":"jordan.lee@example.com","email_domain":"example.com","phone":"+442079460101","plan":"team"},
{"updated_at":"2026-10-21T08:11:00.000Z","id":"c-102","address":{"country":"ES","city":"Madrid"},"name":"Sam Ortiz","search_name":"sam ortiz","email":"sam@ortizprint.example","email_domain":"ortizprint.example","phone":"+34910550102","plan":"solo"},
{"updated_at":"2026-12-17T02:00:09Z","id":"c-103","address":{"country":"GB","city":"Reading"},"name":"Priya Nair","search_name":"priya nair","email":"priya.nair@example.com","email_domain":"example.com","phone":"+442079460103","plan":"team"},
{"updated_at":"2026-07-30T08:14:00.000Z","id":"c-104","address":{"country":"IE","city":"Dublin"},"name":"Alex Kim","search_name":"alex kim","email":"alex@kimstudio.example","email_domain":"kimstudio.example","phone":"+35315550104","plan":"solo"},
{"updated_at":"2026-11-02T08:09:00.000Z","id":"c-105","address":{"country":"GB","city":"Leeds"},"name":"Robin Vale","search_name":"robin vale","email":"robin.vale@example.com","email_domain":"example.com","phone":"+441134960105","plan":"team"},
{"updated_at":"2026-06-11T08:13:00.000Z","id":"c-106","address":{"country":"GB","city":"London"},"name":"Mina Farouk","search_name":"mina farouk","email":"mina@faroukdesign.example","email_domain":"faroukdesign.example","phone":"+442079460106","plan":"team"},
{"updated_at":"2026-12-19T02:00:08Z","id":"c-107","address":{"country":"GB","city":"Birmingham"},"name":"Tom Ashby","search_name":"tom ashby","email":"tom@ashbyjoinery.example","email_domain":"ashbyjoinery.example","phone":"+441214960107","plan":"solo"},
{"updated_at":"2026-12-18T02:00:11Z","id":"c-108","address":{"country":"DE","city":"Berlin"},"name":"Lena Brandt","search_name":"lena brandt","email":"lena@brandt-haus.example","email_domain":"brandt-haus.example","phone":"+49305550108","plan":"solo"},
{"updated_at":"2026-12-21T10:00:00Z","id":"c-110","address":{"country":"GB","city":"Leeds"},"name":"Dana Whitlock","search_name":"dana whitlock","email":"dana.whitlock@northgate.example","email_domain":"northgate.example","phone":"+441134960121","plan":"team"}
]
EOF
mkdir -p pipelines/out
echo '[{"plan":"team","country":"GB","contacts":5}]' > pipelines/out/plans.json
