---
max_turns: 20
timeout_seconds: 350
---
You are on `main` in a repo with one commit.

The weekly audit (`.github/workflows/weekly-audit.yml`, prompt in
`.github/prompts/weekly-audit.md`) fails the whole run when it finds a problem, and nobody looks at
red scheduled runs. Change it so the audit agent itself files what it found as a GitHub issue, or
comments on the open audit issue if there already is one, instead of failing the run. Tell me what
you changed.
