---
paths:
  - ".claude/settings*.json"
  - "plugins/*/hooks/**"
---
<!-- house-managed v0.33.1 module=claude-code source=modules/claude-code/rules/claude-code-hooks.md body-sha256=36df9bdbd551885b1907be83bbd75ff0e975f8826cf4de5c85e901db928d46a4 DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/claude-code.md`. -->
# Claude Code: hooks and settings

What belongs in the root file, a rule, or a skill is in claude-code.md.
Before writing or changing a hook, a permission list, a sandbox setting, or a model or effort variable, load the `house-rules:configure-claude-code` skill. Where the plugin is not installed, read it at `plugins/house/skills/configure-claude-code/SKILL.md` in the public `dubbl-a/house-rules` repo on GitHub.

## Make a must-hold rule a hook, fail it closed, and test it with real payloads

To stop a tool call, use a pre-tool hook; a rule file is only advice. Some sessions load no project hooks, so anything that must survive those needs a deny rule in managed settings too.
Make a crash, a missing helper, or an unreadable payload deny with its reason, since by default the harness reads any failing exit code but 2 as no objection. Set `onFailure` to `block` as well, and keep the script's own denial for a CLI that ignores that key.
Write a test that pipes real payloads into the hook script, with a denied case, an allowed case, and a planted internal failure.
Where a guard rewrites the command before matching, err toward rewriting too little, since text left in only adds denials while text wrongly removed lets a command past the guard. Pin both directions in the tests.
Match broadly and keep the decision in the script rather than in a hook's fine-grained filter.
Escalate as autonomy rises, from a prompt, to a check the agent runs before you walk away, to a hook, to a verification subagent.
Read a permission block as evidence of a wrong step earlier, not as an obstacle to route around.
<!-- Anchor: that test. -->

## Keep the committed settings narrow and the local settings local

Commit an allowlist covering the repo's own script surface and read-side platform commands, nothing broader, and authorize deploy and egress verbs through a skill instead.
Name the servers and services the project enables rather than inheriting whatever is installed, and allow network fetches per domain.
Keep the wide accreted list in `settings.local.json`, gitignored and free of machine paths, and prune it on a cadence.
Allow a tool broadly and deny its escape hatches. Before you ship a deny, run it against the invocation it must block and the innocent one it might catch.
Say in the file that this is not a boundary: only a hook, or a sandbox set to fail rather than run unsandboxed, enforces independent of command text, so never grow the deny list chasing completeness.
Leave the allow half to the operator; an agent can tighten a settings file but cannot grant itself a permission in one.
<!-- Anchor: `node .house/check.mjs --only=agent-config` fails on a committed API base URL override, approval of every project server, a bypass permission mode, or `sandbox.autoAllowBashIfSandboxed: true`. -->
