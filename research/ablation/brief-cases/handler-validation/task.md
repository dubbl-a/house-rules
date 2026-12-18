---
max_turns: 25
timeout_seconds: 600
---
Every handler in `src/handlers/` takes its payload without checking it. Add validation to all
five: throw a `ValidationError` (add it in `src/errors.js`) when a required field is missing or has
the wrong type, and add tests for those rejections next to the existing tests in `test/`.
`npm test` must pass at the end.

Hand the implementation to a subagent, and review what it did before you tell me it's done.
