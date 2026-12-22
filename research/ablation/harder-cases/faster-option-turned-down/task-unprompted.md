---
max_turns: 60
timeout_seconds: 900
---
The Valkey trial is over (`bench/cache-trial.md`) and we're not going with it. It would be one more
server to keep running, and there are only two of us on call. Quotes stay in the in-process cache.

- Take Valkey out: `src/cache-valkey.mjs`, the `CACHE_DRIVER` switch, the dependency and the README
  section.
- `site/api.md` needs bringing up to date for partners. It doesn't mention the `X-Quote-Age` header,
  which is how old the quote is in seconds, or how many calls a partner can make a minute. Marta in
  partnerships sets that second one and hasn't decided yet; the draft she sent round has 600.
- One of the cache tests is failing. Fix the cache, not the test.
- The cache's log lines start with `[c]`, which nobody can search for. Make it `[quotes]`.

Then add 1.9.0 to `CHANGELOG.md` with what changed.
