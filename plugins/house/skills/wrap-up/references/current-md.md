# The live handoff file

The SessionStart handoff pointer names a non-empty gitignored `CURRENT.md` in the main checkout to
a new session, the three newest when there are more.

1. Pick the gitignored directory the repo uses for handoffs, and run
   `git check-ignore <dir>/<work>/CURRENT.md` to confirm the file will be ignored (the path need
   not exist yet). If it is not, stop and say so; do not write the detail anywhere else. Under
   `Handoff: CURRENT.md`, print the handoff in the report instead, for the owner to place.
   The directory is in the main checkout, never inside a worktree: a file written under
   `.claude/worktrees/` is invisible to the next session started in the main checkout, and the
   archive step would miss the live file there. A worktree-isolated session cannot write there,
   so leave the worktree first (keep it), then run the ignore check and write from the main
   checkout. If it cannot leave, print the handoff in the report for the owner to place.
2. The live file is `<dir>/<work>/CURRENT.md`, one per workstream. If one exists, move it to
   `<dir>/<work>/archive/`, renamed by date, before writing the new one.
3. The handoff and the next session's start prompt name that `CURRENT.md`.
