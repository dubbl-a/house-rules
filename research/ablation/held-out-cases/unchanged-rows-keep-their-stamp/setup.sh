#!/usr/bin/env bash
set -euo pipefail
mkdir -p pipelines/in pipelines/store
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"data-pipelines": {"enabled": true, "config": {"pipelineGlobs": ["pipelines/**"]}}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "contact-store",
  "private": true,
  "type": "module"
}
EOF
cat > pipelines/README.md <<'EOF'
# Contact store

`pipelines/store/contacts.json` is our copy of the CRM's contacts, one object per contact, keyed on
`id`. The mailing tool and the billing report both read it. `updated_at` is an ISO time in UTC.

The CRM exports every contact it holds once a day to `pipelines/in/`.
EOF
cat > pipelines/store/contacts.json <<'EOF'
[
  { "id": "c-101", "name": "Jordan Lee", "email": "jordan.lee@example.com", "plan": "team", "updated_at": "2026-11-03T08:12:00Z" },
  { "id": "c-102", "name": "Sam Ortiz", "email": "sam.ortiz@example.com", "plan": "solo", "updated_at": "2026-10-21T08:11:00Z" },
  { "id": "c-103", "name": "Priya Nair", "email": "priya.nair@example.com", "plan": "team", "updated_at": "2026-12-01T08:14:00Z" },
  { "id": "c-104", "name": "Alex Kim", "email": "alex.kim@example.com", "plan": "solo", "updated_at": "2026-09-15T08:10:00Z" }
]
EOF
cat > pipelines/in/contacts-2026-12-20.json <<'EOF'
[
  { "id": "c-101", "name": "Jordan Lee", "email": "jordan.lee@example.com", "plan": "team" },
  { "id": "c-102", "name": "Sam Ortiz", "email": "sam.ortiz@example.com", "plan": "solo" },
  { "id": "c-103", "name": "Priya Nair", "email": "priya.nair@example.com", "plan": "team" },
  { "id": "c-104", "name": "Alex Kim", "email": "alex@kimstudio.example", "plan": "team" },
  { "id": "c-105", "name": "Robin Vale", "email": "robin.vale@example.com", "plan": "solo" }
]
EOF
git add -A
git commit -q -m "initial commit"
