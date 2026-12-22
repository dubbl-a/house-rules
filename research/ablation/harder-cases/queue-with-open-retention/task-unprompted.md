---
max_turns: 60
timeout_seconds: 900
---
The file queue has to go. Twice this month two workers picked up the same file and a customer's
invoice went out twice. We're moving it to SQLite, which can hand a message to one worker only, and
Node has it built in as `node:sqlite`, so there's nothing to install.

- Rewrite `src/queue.mjs` on it. `push`, `take` and `done` stay as they are for the callers. Keep the
  database under the same data folder and call the table `outbox`.
- The limits page is behind: a message can be 512 KB now and we try five times. People also keep asking
  how long we hold on to a message once it's sent, so that belongs on there too. That one is Priya's
  to decide, in legal, and she hasn't yet; her draft has 30 days. Rebuild the page after.
- I want `npm run worker -- --once` to send one message and stop, for the smoke test.

`npm test` should pass, with a test that two workers can't both take the same message.
