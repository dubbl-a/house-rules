---
name: doctor
description: This skill should be used when the user asks to "run the house doctor", "house doctor", "is house healthy here", "check house health", or to explain what a `house doctor` line means and what to do about it.
---

# House doctor

```
node ${CLAUDE_PLUGIN_ROOT}/scripts/house doctor --repo <root>
```

On Codex, where `${CLAUDE_PLUGIN_ROOT}` is unset (confirmed on codex-cli 0.177.4), run `node <that directory>/scripts/house <args>`, where `<that directory>` is the one holding this `skills/` folder.

`<root>` is the repo root (the current directory when omitted). `--json` prints the same facts as one object, the actions in `next`.

A line that needs something done has a `next:` line under it. Report those lines and their actions first, then the rest, as printed; do not work a line out by hand. The doctor always exits 0, so a clean exit proves nothing: read the lines.

This skill is read-only. A `next:` action is for the person to run or decide: name it, and never run `house render --apply`, `house confirm`, `house decline`, `house defer` or `house upgrade --apply` from here, confirm, decline or defer a step for them, edit a setting or `package.json`, or record a deviation. `/house-rules:sync` is the skill that writes files.

This reports house state only. Installation, settings and instruction-file health belong to the harness's own `/doctor` and `/doctor prompt-audit`. In an adopted repo `/doctor prompt-audit` runs without git history, because the shipped deny rule `Bash(git -c *)` covers every git command it uses. Expect that, and keep the rule: `git -c` can run any command through an alias. Where the audit says which of two texts is newer, it is inferring, so check with `git log`.

What no line can tell you:

- `branch protection: on` means a pull request is required; whether the required checks are is not read.
- `auto-compact` does not read managed settings, `--autocompact` or `/autocompact`.
- `recommended packages` is a line-by-line text search of test files and config, so it can miss a need. Check the repo before acting on a `mismatch`.
- `.claude/settings.local.json`, when present, must stay git-ignored; doctor does not check that.
- For a project or local scope install, `house upgrade` runs from that repo or with `--repo`. It prints why it refuses; if the cause cannot be fixed, move the pin by hand as the README's "To move a pin" says, and restart Claude Code after any move.
