# GitHub Projects

Add the pull request or issue with `gh project item-add <number> --owner <owner> --url <url>`, then
set Status with `gh project item-edit`. Adding is idempotent, but Status is a single-select field
set on each call, so read the item's current value first and skip a field already at the target. If
the call fails for the missing scope, print `gh auth refresh -s project` for the user to run and
carry on; do not run it yourself, because it opens a browser sign-in. The same applies on the
continuing path for work still open.
