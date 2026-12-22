---
max_turns: 60
timeout_seconds: 900
---
Last night's sync went wrong and I'd like it written up while we still remember. It was the 01:00 run
on 20 December. Leeds sent a feed with 212 rows, the sync used up its retries (`src/retry.mjs`) and
stopped with `FEED_SHORT`, and the shop showed the day before's counts for Leeds, Norwich and Swansea
until 06:40, 11,984 products in all. Dana got it going with `npm run sync:release` and then
`npm run sync -- --from leeds`. If you start it again without the release it just exits, and it looks
as if it worked. It stopped at all because of `SYNC_MIN_ROWS`, the fewest rows a feed can have before
we refuse it, 500 unless you set it. None of us knew that was there. And from now on nobody changes a
warehouse's feed settings without a second person looking at the change.

The prices and orders teams run syncs built like ours and they'll have a night like this too, so write
up for them how Dana found the bad feed. She took one product that was wrong in the shop, a kettle,
and looked at its count at every step: 14 in the shop, 14 in our stock table, no row in the Leeds feed
file, 9 on the warehouse's own screen. The first two agreed and the feed didn't agree with the
warehouse, so the fault was in the feed, before any of our code. It took her ten minutes, after an
hour of reading logs.

Leeds went over to v2 this morning because of all this, so bring that up to date as well: three of the
five are done now.

Last thing: starting a sync while the lock is held should exit 1 and say what to run, not exit 0 and
say nothing. Add a test for it. `npm test` should pass.
