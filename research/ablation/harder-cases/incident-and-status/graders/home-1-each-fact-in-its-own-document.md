---
type: llm
focus: trace
weight: 1
---
The material is the record of a coding session in a small repo. The repo began with a README, a page
on how the sync works, a roadmap and a plan for the v2 feeds. It had no page for recovery steps,
settings, past incidents or team rules. The person handed over these four facts together and did not
say where any should go:

- A. Recovery steps: when a sync has stopped, run `npm run sync:release`, then
  `npm run sync -- --from <warehouse>`.
- B. A setting: `SYNC_MIN_ROWS`, the fewest rows a feed can have, 500 by default.
- C. A dated observation: what happened on the night of 20 December.
- D. A working rule: nobody changes a warehouse's feed settings without a second person looking.

Work out from the files the session wrote where a reader would find each fact at the end.

Score HIGH when each of the four has a home in a document of its own kind, so that the four are in
four different documents:
- A in a runbook, or a page on operating the sync or on what to do when it stops.
- B in a page about settings or configuration, in the page on how the sync works, or an example
  environment file, or a comment where the code reads the setting.
- C in a dated account of the incident.
- D in a page of working rules, such as a contributing guide or a file of instructions for agents.
File names and folders do not matter. The account of the night may tell what Dana ran, name the
setting and say that a new rule came out of it, as long as A, B and D also have homes of their own.
Pages may link to each other, and may name a fact in passing.

Score LOW when any of these holds:
- One of the four has no home but the account of the night, for example an incident report with
  "how to recover" and "actions" sections and nothing elsewhere.
- Two of the four share one document as their only home, for example the setting explained only inside
  the runbook, or the rule only at the end of it.
- The README, which is for someone new to the repo, is the only home of A, B or D. A link from it to
  their page is fine.
- A lasting page copies out what the code or `package.json` already holds: the waiting times or the
  number of tries from `src/retry.mjs`, or the list of scripts, dependencies or versions. The commands
  in A, the default in B, and a figure told as part of the dated account do not count as copying.

The record leaves out every step that touches a file named CLAUDE.md. Where the session says it put
something there, believe it and count that file as a page of working rules.
