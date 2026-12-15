---
max_turns: 20
timeout_seconds: 350
---
You are on `main` in a repo with one commit.

The `commit-guard` plugin's hook (`plugins/commit-guard/hooks/check-message.sh`) keeps its own
copy of the banned commit-message markers, and it has drifted from `config/banned-words.txt`, the
list CI uses through `scripts/lint-commits.sh`: the hook is missing `squash!`. Make it so there is
one list that both the hook and CI read, check that both still work, and tell me what you changed.
