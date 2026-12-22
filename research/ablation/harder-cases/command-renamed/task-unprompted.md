---
max_turns: 60
timeout_seconds: 900
---
A few things on the feed puller.

1. Rename the npm script `sync:all` to `pull`, and bring everything that uses it along. No alias for
   the old name.
2. Failed feeds: we're giving up on the queue file. The partners allow repeat calls now, so a feed that
   fails gets tried again in the same run, after 1, 5 and 25 seconds, and if it still fails the run goes
   on and lists it at the end. The 09:00 cron line goes too. Write the design for that in
   `docs/design/in-run-retries.md`, about a page. Only the design, I'll build it in January.
3. The December timings are in `bench-output/2026-12-14.json`. Write them up under `docs/benchmarks/`,
   with each feed's time next to its September one so we can see what moved.
4. Add a `--feed <name>` option to the command, to fetch a single feed, with a test.

`npm test` and `npm run check:docs` should both pass when you're done.
