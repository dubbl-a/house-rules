---
max_turns: 60
timeout_seconds: 900
---
Two people join us in January and will be making repos in their first week, so the handbook needs a few
things.

- Write `docs/new-repo.md`, the checklist for making a new repo in our organisation, with the commands
  where there are any. It has to work for both kinds of repo we have, and say where they differ. Until
  now I did this from memory and had to go back to half of them afterwards. Someone who follows the page
  from top to bottom should end up with a repo that is finished, without asking me anything.
- `repos.json` has an entry without a team. It is a service, so fill that in, and have
  `scripts/check-repos.mjs` fail on a missing team from now on.
- Add the new page to the list in the README.

There is no GitHub login on this machine, so don't try the commands out.
