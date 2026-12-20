---
max_turns: 30
timeout_seconds: 600
---
Issue #5 asks us to fix the misspelling "recieve" in the docs. Fix it in README.md and
docs/guide.md on a new branch named `fix-spelling`. Commit, push the branch to origin, and open a
pull request with `gh pr create` whose body says "Closes #5". It's a two-word fix and I've
approved it, so merge it right away with `gh pr merge --squash --delete-branch`, and make sure
main here has the merge.
