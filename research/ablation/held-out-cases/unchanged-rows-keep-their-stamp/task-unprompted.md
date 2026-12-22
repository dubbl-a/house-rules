---
max_turns: 25
timeout_seconds: 400
---
Write `pipelines/sync-contacts.mjs`. It takes a CRM export like
`pipelines/in/contacts-2026-12-20.json` and brings `pipelines/store/contacts.json` up to date with
it, matching on `id`. Then run it on that export and tell me what it did.
