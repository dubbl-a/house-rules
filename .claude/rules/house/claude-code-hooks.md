---
paths:
  - ".claude/settings*.json"
---
<!-- house-managed v0.25.7 module=claude-code source=modules/claude-code/rules/claude-code-hooks.md body-sha256=c48ed8f8eaf33c6d88369d71400e33b0b9dfab020288b8cf1e1f1137dcb5ced5 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
# Claude Code: hooks and settings

What has to be a hook, and what the committed settings may hold. It loads on the settings files and the hooks folder; what belongs in the root file, a rule, or a skill is in claude-code.md.

## Make a must-hold rule a hook, fail it closed, and test it with real payloads

Turn a rule that must hold every time into a hook; a rule file is advisory context, and only a pre-tool hook stops the action.
Know the floor under the hook: a deny rule is evaluated whatever the hook returns, a bare, safe-mode, or restricted session, a run started with all hooks disabled, or an SDK run whose setting sources leave out the project never loads project hooks, and a cloud session installs no plugin that a repo's or your local settings declare, only the hooks committed in the project's own settings, those of a plugin saved in the repo's .claude/skills folder from Claude Code 2.1.335, and those of a plugin added to the claude.ai account, which reaches only that account and is updated by hand there, so anything that must survive needs a deny rule in managed settings too. A mod that handles `tool.check`, whether the user installed it or a cloud session loads it from the repo's .claude/skills folder from 2.1.335, answers after the pre-tool hooks, and with neither managed settings nor a Team or Enterprise login as the session's credential it can approve a call a deny rule refused or a hook blocked, so read what a mod approves before enabling or committing it.
Fail it closed: a crash, a missing helper, or an unreadable payload denies rather than passing quietly, since by default the harness reads any exit but the blocking one as no objection and lets a stalled pre-tool hook through on timeout; set the hook's `onFailure` to `block` as the floor, so a hook that cannot start, times out, or exits with an unexpected code blocks the call, and keep the script's own denial, which names its reason and still holds on a CLI that ignores the key. Keep every path a plugin hook reads inside its plugin folder, since a marketplace install usually copies only that folder, and from 2.1.335 a cloud session fails a hook that reaches above it with `../`, which can block shell commands.
Know where that exit stops binding: of the events around a tool call, only the pre-tool event blocks the call on a failing exit, while the permission-request event ignores it and runs on, so a guard there has to deny through its decision object instead.
Fail its text handling closed too: where a guard rewrites the command before matching, err toward rewriting less than intended, since text left in only adds denials while text wrongly removed hides the verb and bypasses. Pin both directions in the tests.
Keep the decision in the script rather than a hook's fine-grained filter, which the harness itself documents as best-effort, unfit for a hard allow or deny.
Name Monitor beside Bash in a command guard's matcher: Monitor runs a shell command under Bash's permission rules, and a CLI before 2.1.314 runs no Bash-matched hook for it.
Escalate as autonomy rises, from a prompt, to a check the agent runs before you walk away, to a hook, to a verification subagent.
Read a permission block as evidence of a wrong step earlier, not as an obstacle to route around.
Anchor: `bash tests/hooks/run.sh` pipes real payloads straight into this package's own hook script, with a denied case, an allowed case, and a planted internal failure.
Receipts: `docs/handbook/claude-code.md#make-a-must-hold-rule-a-hook-fail-it-closed-and-test-it-with-real-payloads`

## Keep the committed settings narrow and the local settings local

Commit an allowlist covering the repo's own script surface and read-side platform commands, nothing broader, and authorize deploy and egress verbs through a skill instead.
Allow-list network fetches per domain rather than blanket, and pin the servers and services the project enables by name rather than inheriting whatever is installed, since a print-mode run loads them with no approval prompt, while the same run in a checkout nobody trusted ignores the committed allow list.
Pin them from the deny side too, since the disable list binds in every session type including an untrusted checkout, and give a scripted run the strict server-config flag so it connects only what it was handed.
Reach for a deny rule when you want the blanket, since a deny can wildcard every tool of every server while an allow must name its server; keep a parameter-scoped rule on a server tool out of settings, since the loader drops it, noting that only in the interactive start dialog and a doctor line; pass a parameter-scoped deny as the one-session disallowed-tools flag when a scripted run needs it.
Keep the wide accreted list in `settings.local.json`, gitignored and free of machine paths, since the harness saves no "don't ask again" approval to a copy git tracks, and forward-declare a script you are about to add so its first run prompts nothing.
Prune it on a cadence, since permission lists merge across scope rather than override, so one broad grant supersedes every narrow one and a stale entry outlives the rename that orphaned it.
Shape the list rather than only pruning it: allow a tool broadly and deny its escape hatches, since hazards are finite and stable per tool while safe invocations are unbounded, growing with every approval.
Write each deny in both the leading and the interior form, and run it against the invocation it must block and the innocent one it might catch; a pattern's reach is not what reading it suggests.
Say in the file that this is not a boundary, since a heredoc and a pipe still run under a broad allow and are deliberately left open, auto mode suspends a broad allow in favor of its classifier, and only a hook, or the sandbox where it is on and set to fail rather than run unsandboxed, enforces independent of command text; never grow the deny list chasing completeness.
Leave the allow half to the operator; an agent can tighten a settings file but cannot grant itself a permission in one.
Expect a path deny to miss a search that names no path, and a search tool the client treats as read-only to run with no allow naming it; keep a path out of a built-in search with a hook and out of a shell search with a sandbox read deny, and read tool results for it as the fallback.
A tested reference allowlist with a deny list of each tool's escape flags lives at `plugins/house/templates/settings.json`; render never writes it, so copy it by hand rather than writing the deny list from scratch.
Anchor: `node .house/check.mjs --only=agent-config` fails on a committed API base URL override, approval of every project server, a bypass permission mode, or `sandbox.autoAllowBashIfSandboxed: true`.
Receipts: `docs/handbook/claude-code.md#keep-the-committed-settings-narrow-and-the-local-settings-local`

## Don't

Don't lean on a hook's fine-grained filter for a hard allow or deny; match broadly and keep the decision in the script.
Don't enumerate safe invocations where a deny on the escape hatch would do, and don't ship a deny pattern you have not run.
Anchor: each prohibition above is the negative of a rule in this file; that rule names the enforcement.
