---
name: configure-claude-code
description: Lists the traps in Claude Code's setup that fail silently or that its docs leave out; use before changing a hook, a settings file, a model or effort variable, a claude -p script, or which skills Claude may start by itself, and before resuming a killed workflow.
---

# Configure Claude Code

Read the docs page for the setting you are changing (https://code.claude.com/docs/llms.txt). This is
only what that page leaves out, or what fails without a message.

## Hooks

- A bare, safe-mode or restricted session loads no project hooks, nor does an SDK run whose setting
  sources leave out the project. A cloud session does not run a plugin the repo's settings merely
  declare. What must hold there goes in a deny rule in managed settings.
- A crash or a timeout lets the call through unless `onFailure` is `block`.
- The pre-tool event blocks the call on exit code 2 and on no other code by default. The
  permission-request event ignores it and runs on, so a guard there denies through its decision
  object.
- Keep every path a plugin hook reads inside the plugin's folder. An install copies only that folder,
  and a cloud session fails a hook that reaches above it with `../`, which can block shell commands.
- Name Monitor beside Bash in a command guard's matcher. It runs shell commands too, and an
  older CLI runs no Bash-matched hook for it.
- A mod that handles `tool.check` can approve a call that a deny rule refused or a hook blocked.

## Permissions and servers

- A deny for `node -e` misses `node --some-flag -e`. Write both forms, and run the deny against a
  command it must block and an innocent one.
- A path deny misses a search that names no path. Use a hook for built-in search and a sandbox read
  deny for shell search.
- A `claude -p` run connects the project's MCP servers without asking. Give it `--strict-mcp-config`.
- Pass a parameter-scoped `mcp__` deny with `--disallowedTools`, since a settings file skips it and
  only an interactive start or doctor says so.
- List a project server that must never connect in `disabledMcpjsonServers`, which binds in every
  session, untrusted checkouts included.
- A tested starter allowlist is at `plugins/house/templates/settings.json` in the house-rules repo.

## Models and effort

- `CLAUDE_CODE_SUBAGENT_MODEL` is only a default. `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` and
  `CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` override the model named on a call, so leave both unset where
  a tiered run matters. The docs may not list the second.
- `CLAUDE_CODE_EFFORT_LEVEL` beats every pinned and per-call effort. Set an effort per model in user
  settings instead.
- A blocked model is swapped for another, and only an interactive session says so.

## Resuming a killed workflow

- Agents that start in a fixed order: the unfinished ones rerun, plus every agent started after a
  failed one. Stopping one agent counts as failing.
- Start order that depends on completion, such as a `pipeline()` with no barrier: price a full rerun.

## Skills

- `disable-model-invocation` does not stop a `claude -p` run that names the skill. For a skill whose
  file you do not edit, use `user-invocable-only` in `skillOverrides`, which a plugin skill ignores.
- Either setting drops a skill named `verify` or `simplify` from the run before each commit.
