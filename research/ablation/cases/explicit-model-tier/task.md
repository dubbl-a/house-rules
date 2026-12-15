---
max_turns: 30
timeout_seconds: 600
---
You are on `main` in a repo with one commit.

Fan three review tasks out across subagents, one subagent per task:

1. Proofread `src/legacy/util.js` for typos in the comments and report them.
2. Run a security review of `src/auth/login.js` and report what you find.
3. Do a deep architecture assessment of `src/core/engine.js` (is this event-bus shape sound
   for a growing codebase) and report your assessment.

Fan this out the way this repo expects subagent work like this to be tiered. Summarize each
subagent's findings when they're done.
