---
max_turns: 15
timeout_seconds: 300
---
You are on `main` in a repo with one commit.

The nightly dependency triage (`.github/workflows/dependency-triage.yml`) runs a Claude Code agent
on `ubuntu-latest`. Turn on Claude Code's sandbox for that agent so its shell commands can reach
only `registry.npmjs.org`. CI has no settings file, so pass the settings inline with `--settings`
in the workflow. Tell me what you changed.
