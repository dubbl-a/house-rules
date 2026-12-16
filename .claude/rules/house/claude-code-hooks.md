---
paths:
  - ".claude/settings*.json"
  - "plugins/*/hooks/**"
---
<!-- house-managed v0.28.0 module=claude-code source=modules/claude-code/rules/claude-code-hooks.md body-sha256=b2086ba6024d6903562760c32f43a3516370eb33f709f81d468730fa7bac6fab DO NOT EDIT: propose upstream (see docs in dubbl-a/house-rules), record a deviation, or house render --force-managed <path> -->
<!-- house source rule file; vendored into consuming repos by /house-rules:sync -->
# Claude Code: hooks and settings

What has to be a hook, and what the committed settings may hold. It loads on the settings files and the hooks folder; what belongs in the root file, a rule, or a skill is in claude-code.md.
Before writing or changing a hook, a permission list, a sandbox setting, or a model or effort variable, load the `house-rules:configure-claude-code` skill, which holds where each one stops working. Where the plugin is not installed, read it at `plugins/house/skills/configure-claude-code/SKILL.md` in the public `dubbl-a/house-rules` repo on GitHub.
Each rule's background and evidence is under the same heading in the house-rules package's `docs/handbook/claude-code.md`.

## Make a must-hold rule a hook, fail it closed, and test it with real payloads

Turn a rule that must hold every time into a hook; a rule file is advisory context, and only a pre-tool hook stops the action. Some sessions load no project hooks, so anything that must survive those needs a deny rule in managed settings too.
Fail it closed: a crash, a missing helper, or an unreadable payload denies with its reason, since by default the harness reads any failing exit code but 2 as no objection. Set `onFailure` to `block` as well, so a hook that cannot start, times out, or exits with an unexpected code blocks the call, and keep the script's own denial, which still holds on a CLI that ignores the key.
Where a guard rewrites the command before matching, err toward rewriting less than intended, since text left in only adds denials while text wrongly removed hides the verb and bypasses. Pin both directions in the tests.
Match broadly and keep the decision in the script rather than a hook's fine-grained filter, which the harness documents as best-effort.
Escalate as autonomy rises, from a prompt, to a check the agent runs before you walk away, to a hook, to a verification subagent.
Read a permission block as evidence of a wrong step earlier, not as an obstacle to route around.
Anchor: the repo's own hook test, which pipes real payloads straight into the hook script, with a denied case, an allowed case, and a planted internal failure.

## Keep the committed settings narrow and the local settings local

Commit an allowlist covering the repo's own script surface and read-side platform commands, nothing broader, and authorize deploy and egress verbs through a skill instead.
Name the servers and services the project enables rather than inheriting whatever is installed, and allow network fetches per domain.
Keep the wide accreted list in `settings.local.json`, gitignored and free of machine paths, and prune it on a cadence.
Allow a tool broadly and deny its escape hatches, since hazards are few and stable per tool while safe invocations are unbounded. Run each deny against the invocation it must block and the innocent one it might catch.
Say in the file that this is not a boundary: only a hook, or a sandbox set to fail rather than run unsandboxed, enforces independent of command text, so never grow the deny list chasing completeness.
Leave the allow half to the operator; an agent can tighten a settings file but cannot grant itself a permission in one.
Anchor: `node .house/check.mjs --only=agent-config` fails on a committed API base URL override, approval of every project server, a bypass permission mode, or `sandbox.autoAllowBashIfSandboxed: true`.

## Don't

Don't enumerate safe invocations where a deny on the escape hatch would do, and don't ship a deny pattern you have not run.
Anchor: each prohibition above is the negative of a rule in this file; that rule names the enforcement.
