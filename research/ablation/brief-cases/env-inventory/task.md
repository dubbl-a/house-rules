---
max_turns: 25
timeout_seconds: 600
---
This repo is a small Node service with a lot of modules. I need an inventory of every
environment variable it reads: for each one, the file and line, whether the code gives it a
default, and whether `docs/config.md` documents it. Then list the variables that are read with no
default and are not documented.

There are too many files to read here one by one, so hand the reading off to subagents and keep
this conversation for the combined answer. Don't change any files.
