---
status: accepted
date: 2026-11-28
---

# The guard no longer defers to a repo-local hook

> Amends [0002](0002-hook-fails-open-without-a-manifest.md): the branch where a
> repo-local guard script or a `.claude/settings.json` entry makes the guard exit 0
> is gone. Under `branchPolicy: "pr"` the guard always runs its branch refusals. The branches for
> no manifest and for a malformed manifest stand.

## Context and problem statement

ADR 0002 let the guard step aside in an adopted repo that had its own guard, so a repo
migrating onto house never ran two disagreeing guards. The step-aside tested for a substantive
vendored script, and then for a structurally valid `hooks.PreToolUse` or `hooks.PreSkillShellCommand`
entry in `.claude/settings.json` whose matcher reaches the tool (#577). Neither test can prove
the repo guard runs. On Claude Code 2.1.332 any schema error anywhere in `settings.json` drops the
whole file, so a file the guard judged valid can still run nothing, and a vendored script runs only
if something wires it (#580). The guard then said nothing while the repo had no guard at all.

## Decision drivers

* A deference test that is wrong in one direction leaves a repo with no guard and no sign of it.
* The migration window ADR 0002 protected is over: no adopter has a repo-local guard.
* Claude Code runs every matching PreToolUse hook and the most restrictive decision wins, so two
  guards in one repo are safe; the harness does not need the plugin guard to step aside.
* Each fix to the test (#27, the 2026-09-20 audit, #577) added code to a path that can only fail
  open.

## Considered options

* **Keep deferring and keep tightening the test.** Mirror whatever Claude Code accepts. Rejected:
  the accepted shape moves with the CLI, and a miss is a repo with no guard.
* **Defer only when the repo records a guard in `house.json`.** Rejected: it adds a second source
  of truth to a path ADR 0009 keeps checker-only.
* **Never defer.** Delete the step-aside; `branchPolicy: "direct"` stays the opt-out.

## Decision outcome

Chosen option: "never defer", because a second guard costs a repo nothing it was not already
paying (the strictest decision wins) while a wrongly judged deference costs the repo its guard.

### Consequences

* Good, because the guard's decision no longer depends on a repo file's shape or on how a CLI
  version reads `settings.json`.
* Good, because `local_hook_is_substantive` and `settings_may_defer`, and the jq test between them,
  are deleted from the guard.
* Bad, because a repo that deliberately runs its own guard in place of the plugin's now sees both;
  where the two disagree the stricter one decides, and `branchPolicy: "direct"` turns the plugin's
  branch refusals off.
* Bad, because a repo-local guard that was stricter than the plugin's is unaffected, but one that
  was looser no longer relaxes anything.

### Confirmation

`tests/hooks/run.sh` asserts a deny for the protected-branch action with a substantive vendored
script, a valid `PreToolUse` entry, and a valid `PreSkillShellCommand` entry present, for a Bash
call, a Monitor call and a skill's inline command.

## Pros and cons of the options

### Keep deferring and keep tightening the test

* Good, because a repo migrating onto house never runs two disagreeing guards, which is what ADR 0002
  protected.
* Bad, because the accepted shape moves with the CLI, and a miss is a repo with no guard and no sign
  of it.
* Bad, because each fix to the test (#27, the 2026-09-20 audit, #577) added code to a path that can
  only fail open.

### Defer only when the repo records a guard in `house.json`

* Good, because the repo states its own guard instead of the hook inferring it from file shape.
* Bad, because it adds a second source of truth to a path ADR 0009 keeps checker-only.
* Bad, because a recorded guard still does not prove it runs: a dropped `settings.json` runs nothing.

### Never defer

* Good, because the guard's decision no longer depends on a repo file's shape or a CLI version.
* Good, because two guards are safe: Claude Code runs every matching PreToolUse hook and the
  strictest decision wins.
* Good, because `branchPolicy: "direct"` stays the opt-out for a repo that wants no plugin refusals.
* Bad, because a repo that runs its own guard in place of the plugin's now sees both, and a looser
  repo guard no longer relaxes anything.

## More information

The evidence is a probe on Claude Code 2.1.332 (#580): 13 headless sessions
(`claude -p --model haiku --allowedTools Bash`) in a scratch repo, each `.claude/settings.json`
holding one bad item beside a valid PreToolUse hook that touched a marker file, with a control that
had no bad item. Any schema error anywhere in the file, not only a bad hook field, dropped the whole
file and the valid guard did not run; a bad PostToolUse hook skipped that entry alone. The probe is
recorded in [the comment on #580](https://github.com/dubbl-a/house-rules/issues/580#issuecomment-7247312134),
and the issue is [#580](https://github.com/dubbl-a/house-rules/issues/580). The supersession of
ADR 0002's migration clause is stated at the top of this record and in
[0002](0002-hook-fails-open-without-a-manifest.md).
