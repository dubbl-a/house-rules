# Claude Code: hooks and settings

What has to be a hook, and what the committed settings may hold.

## Make a must-hold rule a hook, fail it closed, and test it with real payloads

Turn a rule that must hold every time into a pre-tool hook, since a rule file is only advice, and back anything that must hold in every session type with a deny rule in managed settings. Make the hook fail closed: set `onFailure` to `block`, and have a crash, missing helper or unreadable payload deny with a reason. Keep the decision in the script rather than the hook's matcher filter, and name Monitor beside Bash in a command guard's matcher. Test it by piping real payloads into it: a denied case, an allowed case and a planted internal failure.

## Keep the committed settings narrow and the local settings local

Commit an allowlist covering only the repo's own scripts and read-only platform commands, with network fetches allowed per domain and project servers named, and route deploy and egress verbs through a skill. Keep the broad accreted list in gitignored `settings.local.json`. Allow a tool broadly and deny its escape hatches, starting from `plugins/house/templates/settings.json`, and run each deny against the command it must block and an innocent one it might catch. Never grant yourself a permission: an agent may tighten settings, but the allow half is the operator's.
