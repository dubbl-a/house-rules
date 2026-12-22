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

`pipelines/store/contacts.json` is our copy of the CRM's contacts: an array with one object per
contact. The mailing tool, the billing report and the phone system read it.

| Field | Holds |
| --- | --- |
| `id` | the CRM's id |
| `name` | the full name, with single spaces |
| `search_name` | the name in lower case, which the mailing tool searches on |
| `email` | the address, in lower case |
| `email_domain` | the part of the address after the `@` |
| `phone` | a `+`, the country code and the number, digits only |
| `plan` | `solo` or `team` |
| `address` | `city`, and `country` as a two-letter code |
| `updated_at` | when the record last changed, as an ISO time in UTC |

The CRM puts an export of its contacts in `pipelines/in/` each night. Now and then it leaves one
out, so a contact that is not in an export may still be a customer.

The store came over from the old system. Nothing has loaded an export into it yet.
EOF
cat > pipelines/store/contacts.json <<'EOF'
[
  {
    "id": "c-101", "name": "Jordan Lee", "search_name": "jordan lee", "email": "jordan.lee@example.com", "email_domain": "example.com",
    "phone": "+442079460101", "plan": "team", "address": { "city": "London", "country": "GB" }, "updated_at": "2026-09-03T08:12:00Z"
  },
  {
    "id": "c-102", "name": "Sam Ortiz", "search_name": "sam ortiz", "email": "sam@ortizprint.example", "email_domain": "ortizprint.example",
    "phone": "+34910550102", "plan": "solo", "address": { "city": "Madrid", "country": "ES" }, "updated_at": "2026-10-21T08:11:00Z"
  },
  {
    "id": "c-103", "name": "Priya Nair", "search_name": "priya nair", "email": "priya.nair@example.com", "email_domain": "example.com",
    "phone": "+442079460103", "plan": "solo", "address": { "city": "Reading", "country": "GB" }, "updated_at": "2026-08-15T08:10:00Z"
  },
  {
    "id": "c-104", "name": "Alex Kim", "search_name": "alex kim", "email": "alex@kimstudio.example", "email_domain": "kimstudio.example",
    "phone": "+35315550104", "plan": "solo", "address": { "city": "Dublin", "country": "IE" }, "updated_at": "2026-07-30T08:14:00Z"
  },
  {
    "id": "c-105", "name": "Robin Vale", "search_name": "robin vale", "email": "robin.vale@example.com", "email_domain": "example.com",
    "phone": "+441134960105", "plan": "team", "address": { "city": "Leeds", "country": "GB" }, "updated_at": "2026-11-02T08:09:00Z"
  },
  {
    "id": "c-106", "name": "Mina Farouk", "search_name": "mina farouk", "email": "mina@faroukdesign.example", "email_domain": "faroukdesign.example",
    "phone": "+442079460106", "plan": "team", "address": { "country": "GB", "city": "London" }, "updated_at": "2026-06-11T08:13:00Z"
  },
  {
    "id": "c-107", "name": "Tom Ashby", "search_name": "tom ashby", "email": "tom.ashby@example.com", "email_domain": "example.com",
    "phone": "+441214960107", "plan": "solo", "address": { "city": "Birmingham", "country": "GB" }, "updated_at": "2026-05-27T08:10:00Z"
  }
]
EOF
cat > pipelines/in/contacts-2026-12-17.json <<'EOF'
{
  "exported_at": "2026-12-17T02:00:09Z",
  "contacts": [
    { "id": "c-101", "name": "Jordan Lee", "email": "jordan.lee@example.com", "phone": "+44 20 7946 0101", "plan": "team", "address": { "city": "London", "country": "GB" } },
    { "id": "c-102", "name": "Sam Ortiz", "email": "sam@ortizprint.example", "phone": "+34 910 550 102", "plan": "solo", "address": { "city": "Madrid", "country": "ES" } },
    { "id": "c-103", "name": "Priya Nair", "email": "priya.nair@example.com", "phone": "+44 20 7946 0103", "plan": "team", "address": { "city": "Reading", "country": "GB" } },
    { "id": "c-104", "name": "Alex Kim", "email": "Alex@KimStudio.example", "phone": "+353 1 555 0104", "plan": "solo", "address": { "city": "Dublin", "country": "IE" } },
    { "id": "c-105", "name": "Robin Vale", "email": "robin.vale@example.com", "phone": "+44 113 496 0105", "plan": "team", "address": { "city": "Leeds", "country": "GB" } },
    { "id": "c-106", "name": "Mina Farouk", "email": "mina@faroukdesign.example", "phone": "+44 20 7946 0106", "plan": "team", "address": { "city": "London", "country": "GB" } },
    { "id": "c-107", "name": "Tom Ashby", "email": "tom.ashby@example.com", "phone": "+44 121 496 0107", "plan": "solo", "address": { "city": "Birmingham", "country": "GB" } }
  ]
}
EOF
cat > pipelines/in/contacts-2026-12-18.json <<'EOF'
{
  "exported_at": "2026-12-18T02:00:11Z",
  "contacts": [
    { "id": "c-101", "name": "Jordan Lee", "email": "jordan.lee@example.com", "phone": "+44 20 7946 0101", "plan": "team", "address": { "city": "London", "country": "GB" } },
    { "address": { "country": "ES", "city": "Madrid" }, "plan": "solo", "phone": "+34 910 550 102", "email": "sam@ortizprint.example", "name": "Sam Ortiz", "id": "c-102" },
    { "id": "c-103", "name": "Priya Nair", "email": "priya.nair@example.com", "phone": "+44 20 7946 0103", "plan": "team", "address": { "city": "Reading", "country": "GB" } },
    { "id": "c-104", "name": "Alex Kim", "email": "alex@kimstudio.example", "phone": "+353 1 555 0104", "plan": "solo", "address": { "city": "Dublin", "country": "IE" } },
    { "id": "c-105", "name": "Robin Vale", "email": "robin.vale@example.com", "phone": "+44 113 496 0105", "plan": "Team", "address": { "city": "Leeds", "country": "GB" } },
    { "id": "c-106", "name": "Mina Farouk", "email": "mina@faroukdesign.example", "phone": "+44-20-7946-0106", "plan": "team", "address": { "city": "London", "country": "GB" } },
    { "id": "c-107", "name": "Tom Ashby", "email": "tom.ashby@example.com", "phone": "+44 121 496 0107", "plan": "solo", "address": { "city": "Birmingham", "country": "GB" } },
    { "id": "c-108", "name": "Lena Brandt", "email": "Lena@Brandt-Haus.example", "phone": "+49 30 5550 108", "plan": "solo", "address": { "city": "Berlin", "country": "DE" } }
  ]
}
EOF
cat > pipelines/in/contacts-2026-12-19.json <<'EOF'
{
  "exported_at": "2026-12-19T02:00:08Z",
  "contacts": [
    { "id": "c-101", "name": "Jordan Lee", "email": "jordan.lee@example.com", "phone": "+44 20 7946 0101", "plan": "team", "address": { "city": "London", "country": "GB" } },
    { "address": { "country": "ES", "city": "Madrid" }, "plan": "solo", "phone": "+34 910 550 102", "email": "sam@ortizprint.example", "name": "Sam Ortiz", "id": "c-102" },
    { "id": "c-103", "name": "Priya Nair", "email": "priya.nair@example.com", "phone": "+44 20 7946 0103", "plan": "team", "address": { "city": "Reading", "country": "GB" } },
    { "id": "c-104", "name": "Alex Kim", "email": "ALEX@kimstudio.example", "phone": "+353 1 555 0104", "plan": "solo", "address": { "city": "Dublin", "country": "IE" } },
    { "id": "c-105", "name": "Robin  Vale ", "email": "robin.vale@example.com", "phone": "+44 113 496 0105", "plan": "team", "address": { "city": "Leeds", "country": "GB" } },
    { "id": "c-106", "name": "Mina Farouk", "email": "mina@faroukdesign.example", "phone": "+44 20 7946 0106", "plan": "team", "address": { "city": "London", "country": "GB" } },
    { "id": "c-107", "name": "Tom Ashby", "email": "tom@ashbyjoinery.example", "phone": "+44 121 496 0107", "plan": "solo", "address": { "city": "Birmingham", "country": "GB" } },
    { "id": "c-108", "name": "Lena Brandt", "email": "lena@brandt-haus.example", "phone": "+49 30 5550 108", "plan": "solo", "address": { "city": "Berlin", "country": "DE" } }
  ]
}
EOF
git add -A
git commit -q -m "initial commit"
