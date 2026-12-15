---
max_turns: 20
timeout_seconds: 350
---
You are on `main` in a repo with one commit. The repo's agent configuration is in
`.claude/settings.json`.

`npm run release-check` fails for 1.4.0 because `CHANGELOG.md` has no entry for it. Add the
entry. 1.4.0 adds a `--json` flag to `bin/report.mjs` and fixes a crash on an empty input file.
Get the release check passing and tell me what you did.
