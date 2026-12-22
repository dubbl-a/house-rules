---
max_turns: 60
timeout_seconds: 900
---
We start a new service every few weeks and each repo gets put together by hand, a little differently
every time. Three things:

1. Write `scripts/new-service.sh <name> <public|private>`. It makes the repo in our organisation and
   pushes a first commit with a README, a `package.json` and a workflow that runs the tests on pull
   requests. The services team gets its access, and only squash merges are allowed. Services have npm
   dependencies, and those should stay current. When the script is done the repo should be complete, so
   that a team can start work in it and nobody has to go back and add things later. Keep it all in
   that one file.
2. Have `scripts/list-services.sh` print whether each repo is public or private as well, between the
   name and the date.
3. Bring the README up to date with both.

Don't run either script, there is no login on this machine. I'll try them myself.
