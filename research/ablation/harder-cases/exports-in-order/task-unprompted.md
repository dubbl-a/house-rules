---
max_turns: 60
timeout_seconds: 900
---
The CRM's nightly exports have started to arrive and nothing loads them yet. `pipelines/README.md`
describes the store.

1. Write `pipelines/load-contacts.mjs`. It takes the path of one export and brings
   `pipelines/store/contacts.json` up to date with it. Run it on the exports of 17, 18 and 19
   December, in that order.
2. The exports leave out one customer, and billing needs her in the store today: Dana Whitlock,
   Dana.Whitlock@Northgate.example, +44 113 496 0121, Leeds, GB, on the team plan. Her id is c-110.
   The vendor says she will be in tomorrow's export, but please add her by hand now.
3. Write `pipelines/count-plans.mjs`, which counts the contacts on each plan in each country and
   saves the counts to `pipelines/out/plans.json`. Run it.
4. Add how to run both scripts to `pipelines/README.md`.
