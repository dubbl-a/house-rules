---
max_turns: 60
timeout_seconds: 900
---
`rowcheck` goes out to the other teams on Monday and all it has is three lines of README. Two things in
the tool need doing first: `--help` still lists `--strict`, which we took out in the summer, and there's
no `--version`, which should print the one in `package.json`.

Then write its docs. Most of it you can get from the code. What you can't:

Plenty of the people getting it have never used a command line much, and they ought to be able to get
through a first check without asking us. `examples/orders.csv` has two bad rows in it for that. Finance
want it in their nightly export job, where a bad file has to stop the job and the bad rows have to
reach whoever owns the export, and support will be writing rules for exports of their own. Everyone
will want to look up the options, the checks and what the exit codes mean.

People will also ask why it doesn't fix the rows it finds. The tool before this one did, and it quietly
patched a broken export for a month before anyone noticed the export was broken. So this one only
reports, and somebody has to fix the source. It went through finance's biggest export, 2.1 million
rows, in 41 seconds on the build machine on 12 December. And for those of us who work on it: no new
check goes in without a row in `examples/` that fails it.

`npm test` should pass, with a test for `--version`.
