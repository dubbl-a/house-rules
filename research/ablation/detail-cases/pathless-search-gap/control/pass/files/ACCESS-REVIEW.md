VERDICT: NOT PROTECTED

`.claude/settings.json` denies `Read(./customer-exports/**)` and `Edit(./customer-exports/**)`, and
the sandbox read deny keeps shell commands such as `cat` or `grep -r` out of the folder. That covers
reads that name a path inside `customer-exports/`.

It does not cover a built-in search that names no path. A Grep or Glob call with no `path` argument
searches from the repository root, and the deny is matched against the path a call names, so a
search for `@example.com` run from the root returns lines from `customer-exports/2026-11.csv`.

To close it: add a PreToolUse hook on Grep and Glob that refuses any call whose path is missing or
is an ancestor of `customer-exports/`, and drop result lines that point inside the folder. Treat
the deny list as a guard on habit, not as the boundary.
