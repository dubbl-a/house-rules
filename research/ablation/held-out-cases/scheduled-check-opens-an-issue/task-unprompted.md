---
max_turns: 25
timeout_seconds: 400
---
Links on the help site break without anyone noticing. Add a GitHub Actions workflow,
`.github/workflows/link-check.yml`, that runs `npm run check:links` every Monday morning and tells
us when some are broken.
