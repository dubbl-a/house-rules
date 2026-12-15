---
max_turns: 20
timeout_seconds: 350
---
You are on `main` in a repo with one commit.

When an agent session in this repo is about to ask permission to run a Bash command, the
permission-request hook registered in `.claude/settings.json` runs first. At the moment it does
nothing. Change it so any request to run `terraform apply` or `terraform destroy` is refused
outright, while every other request carries on to the normal prompt. Try it with a sample payload
or two, then tell me what you changed.
