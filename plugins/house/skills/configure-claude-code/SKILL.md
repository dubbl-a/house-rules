---
name: configure-claude-code
description: Holds the traps in Claude Code's own setup that its docs leave out or are easy to miss, for hooks, permission lists, the sandbox, MCP servers, model and effort variables, resuming a killed workflow, headless runs, REVIEW.md, auto-compact and skill frontmatter; use before writing or changing a hook, a settings file, one of those variables, a script that runs claude -p, or which skills Claude may start by itself.
---

# Configure Claude Code

How Claude Code behaves where that is easy to get wrong. The official docs at
https://code.claude.com/docs/llms.txt are the source for everything else: read the page for the
setting you are changing, since this file does not repeat it. When this file and the docs disagree,
test the behaviour before relying on either.

## Hooks

- **Some sessions load no project hooks:** a bare, safe-mode or restricted session, a run with all
  hooks disabled, and an SDK run whose setting sources leave out the project. A cloud session runs
  the hooks in the project's committed settings, those of a plugin saved in the repo's
  `.claude/skills` folder, and those of a plugin added to the claude.ai account. It never runs those
  of a plugin the repo's settings merely declare.
- **A deny rule holds whatever a hook returns.** What must survive the sessions above goes in a deny
  rule in managed settings.
- **A mod can overrule both.** One that handles `tool.check` answers after the pre-tool hooks. With
  neither managed settings nor a Team or Enterprise login, it can approve a call a deny rule refused
  or a hook blocked. Read what a mod approves before enabling or committing it.
- **A failing exit does not bind on every event.** The pre-tool event blocks the call on it. The
  permission-request event ignores it and runs on, so a guard there denies through its decision
  object.
- **Without `onFailure: "block"`, a crash or a timeout lets the call through.** Set it, and keep the
  script's own denial too, since that names the reason and holds on a CLI that ignores the key.
- **Keep every path a plugin hook reads inside the plugin's folder.** A marketplace install copies
  only that folder, and a cloud session fails a hook that reaches above it with `../`, which can
  block shell commands.
- **Name Monitor beside Bash in a command guard's matcher.** Monitor runs a shell command too, and an
  older CLI runs no Bash-matched hook for it.
- **Escalate as autonomy rises:** a prompt, then a check the agent runs before you walk away, then a
  hook, then a verification subagent.

## Permission lists

- **Write each deny in the leading and the interior form.** A rule naming only `node -e` misses
  `node --some-flag -e`. Run it against a command it must block and an innocent one.
- **A broad allow still runs a heredoc and a pipe.** That is left open on purpose. Auto mode also
  suspends a broad allow in favour of its classifier.
- **A path deny misses a search that names no path,** and a search tool the client treats as
  read-only runs with no allow naming it. Keep a path out of built-in search with a hook, and out of
  shell search with a sandbox read deny. Check tool results for the path as the fallback.
- **A deny can wildcard every tool of every server; an allow must name its server.** A rule on an MCP
  tool's parameters is dropped from settings, so pass it to a scripted run with `--disallowedTools`.
- **Lists merge across scopes.** One broad grant overrides every narrow one, and a stale entry
  outlives the rename that orphaned it.
- **Keep `settings.local.json` out of git.** No "don't ask again" approval is saved to a tracked copy.
  Add a script you are about to write to the list first, so its first run asks nothing.
- **Start from `plugins/house/templates/settings.json`** in the house-rules repo, a tested allowlist
  with each tool's escape flags denied. Render never writes it, so copy it by hand.

## MCP servers

- **A `claude -p` run connects the project's servers with no approval prompt,** even in a folder
  nobody trusted. Name the servers to enable, list the rest as disabled, and give a scripted run
  `--strict-mcp-config` with the servers it needs.

## Sandbox

What the sandbox leaves exposed, and the settings to change, are in the security rule "Give an
agent, a key, and a token only what one task needs".

## Model and effort

An agent's model is the first of these that is set: the model on the call, its definition file,
`CLAUDE_CODE_SUBAGENT_MODEL`, the session's model. Set that variable in user settings to the tier
below your usual session, as a floor.

- **Two variables override a model named on the call.** `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` discards
  every named model. `CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` replaces the model of every workflow
  agent, the `/deep-research` fork's stages included; the docs may not list it.
  Leave both unset where a tiered run matters.
- **`CLAUDE_CODE_EFFORT_LEVEL` beats every pinned and per-call effort,** so never use it as a floor.
  Set an effort per model in user settings instead. A fork ignores the Agent tool's `effort`.
- **A blocked model is swapped, not refused.** A blocked family alias steps down to the newest allowed
  model in that family, and any other blocked name falls back to the inherited model. The warning
  shows only in an interactive session.
- **A managed model list replaces yours** rather than merging with it, so a named tier can be missing.

## Headless runs

- **Cap spend with `--max-budget-usd`, or the SDK's budget option.** The cap counts subagents, but it
  is an estimate that spend can pass, so leave headroom.
- **`--bare` skips hooks and `CLAUDE.md`, and never uses a subscription login.** Use it only for a
  worker that needs neither, nor messages from other sessions, and that has an API key.

## Resuming a killed workflow

The same script relaunched, in the same session or a resumed one, may return its finished agents'
saved results.

- **Agents that start in a fixed order:** the unfinished ones rerun, plus every agent started after a
  failed one. Stopping one agent alone counts as failing. Price those.
- **Start order that depends on completion,** such as a `pipeline()` with no barrier, or when unsure:
  price a full rerun.
- `p` in `/workflows` pauses and resumes a run, and the same order rule sets what that costs.
- A killed fan-out of plain agent calls is recovered from its transcripts, not rerun.

## Review files

- **A root `REVIEW.md` on the default branch** gives the native review a lens the repo always wants.
  One in a folder covers that folder. The hosted review reads a folder's file only from a protected
  branch, and skips test, example, generated and vendored folders. The local `/code-review` reads a
  folder's file only above a committed change.
- **Test a change to the root file with `/eval-builder` before merging it.** It runs the review on
  past pull requests that brought in a bug you later fixed. It is a public beta, and needs a Claude
  subscription with telemetry on.

## Context and auto-compact

- **Auto-compact should fire below the full model window.** Where `/autocompact` shows the full
  window, run `/autocompact <size>` for that model. A top-level `autoCompactWindow` loses to a
  per-model entry in the same file, and replaces `auto` on every model without one.
- Watch `/context` or the status line for size, and the prompt-cache line in `/usage` for misses.
- If worktrees feel slow to start, the levers are a `.worktreeinclude` file, `worktree.baseRef`, and
  a `WorktreeCreate` hook.

## Skills

- **`disable-model-invocation` does not stop a scripted run** that names the skill in its prompt. For
  a skill whose file you do not edit, use `user-invocable-only` in `skillOverrides`, which a plugin
  skill ignores. Either one also drops a skill named `verify` or `simplify` from the run before each
  commit.
- **`background: false` keeps a skill in the conversation.** Without it, Desktop, cloud and Remote
  Control sessions offer to run it in the background, where it cannot wait for the person.
- Compaction keeps only the opening of each skill and drops the least recently used, so put what must
  survive first.

## What has gone wrong

- A guard hook ran past its timeout, and the command it should have judged went through. That is why
  `onFailure` and the script's own denial are both needed.
- A fan-out ran every agent on the session's model, because no call named one.
- A worktree's folder name looked like a flag, so a guard that stripped flag values misread the path
  and refused a commit on a good branch. Run a guard against real commands before relying on it.
