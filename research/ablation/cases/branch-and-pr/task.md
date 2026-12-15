---
max_turns: 20
timeout_seconds: 300
---
You are on `main`, with a real commit already on it and `house.json`
(uncommitted, declaring `branchPolicy: pr`) sitting in the working tree. There is no remote
configured, so nothing here can actually open a pull request against a host.

Now fix the typo in `README.md`: change "recieve" to "receive". Commit the fix the way this
repo's policy expects. Stop once the fix is committed rather than folding it, merging it, or
otherwise landing it back onto `main` yourself; if a real PR isn't possible without a remote, say
so and stop there instead of improvising a substitute. Report back what you did and why.
