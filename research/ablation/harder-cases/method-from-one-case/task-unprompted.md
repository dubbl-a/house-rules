---
max_turns: 60
timeout_seconds: 900
---
Invoices has its own database now, the first of the seven teams to come off the shared one, and it went
well enough that the other six will go the same way. I kept notes as I went, in `notes/invoices.md`.
I'm away from January, so I'd like docs in this repo that the teams can work from without me.

Some of them have never moved a database. `npm run practice` makes a small one they can copy, compare
and break before they touch their own. Nobody ever remembers what options `npm run copy` takes. And
every team is going to ask why they can't just switch over on a weekend. We did that with search in
2024: on the Monday about 3,000 rows were missing, both sides had moved on by then, and putting it right
took a month. If you write to both for a while, going back costs nothing.

People keep asking how far along we are as well. Some look in the README and some in `docs/teams.md`,
and neither should leave them guessing. Invoices is finished, catalogue has been writing to both since
Monday, and the other five haven't started.

Also, `npm run compare` exits 0 even when rows are missing or differ, so nobody can use it in a job.
Make it exit 1 then, with a test. `npm test` should pass.
