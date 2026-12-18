<!-- docs-drift-ignore-file: a verbatim model reply, kept as returned on 2026-12-17 -->
## 1. Coverage ledger

I compared the tagged source files using `git show` and the complete module diff between `v0.27.0` and `v0.28.0`. The 15 source rule files, orchestration text and two new skills are unchanged between `v0.28.0` and `3a37ca6`. I independently reproduced the reduction from 30,046 to 24,456 words and from 143 to 136 headings, excluding `## Don't`.

**The principal finding is that the method has been better at preserving the subjects of rules than at preserving their individual instructions.** The losses include judgments that the existing experiments never asked a model to make. Several are worth restoring. Others are reasonable cuts whose justification needs correcting.

In the ledger, references to numbered findings are to part 2. A loss includes a weaker instruction or a lost discovery cue, even where I recommend leaving it out.

### Six substantive trims

| Rule | Old and current comparison | Result |
|---|---|---|
| Anchor every claim | `v0.27.0:plugins/house/modules/docs/rules/docs.md:6-12` → `plugins/house/modules/docs/rules/docs.md:7-13` | Lost two specific verification instructions. Findings 5 and 16. |
| Prove a check can fail | `v0.27.0:plugins/house/modules/engineering/rules/engineering.md:20-26` → `plugins/house/modules/engineering/rules/engineering.md:19-23` | Lost requirements for batch validation, real cases, promotion and evidence. Findings 6 and 7. |
| Verify the served artifact | `v0.27.0:plugins/house/modules/engineering/rules/engineering.md:28-34` → `plugins/house/modules/engineering/rules/engineering.md:25-29` | Lost five applications of the general rule. Finding 4. |
| Make every waiver print its reason | `v0.27.0:plugins/house/modules/engineering/rules/engineering.md:50-55` → `plugins/house/modules/engineering/rules/engineering.md:43-47` | Lost deliberate friction. Finding 21. |
| Migrate before deploying | `v0.27.0:plugins/house/modules/deployment/rules/deployment.md:26-32` → `plugins/house/modules/deployment/rules/deployment.md:23-27` | Lost the scheduled-workflow instruction. Finding 3. |
| Ship both controls | `v0.27.0:plugins/house/modules/testing/rules/testing.md:52-58` → `plugins/house/modules/testing/rules/testing.md:46-50` | Cleanup survives elsewhere in the same file for disposable workspaces. Wider wording and a cross-reference disappeared. Finding 18. |

### Five merges

| Merge | Old and current comparison | Result |
|---|---|---|
| Anchors, gate and existing commands | `v0.27.0:plugins/house/modules/docs/rules/docs.md:6-19,95-102` → `plugins/house/modules/docs/rules/docs.md:7-13` | The merge itself preserves the three principal obligations. Earlier losses above, plus a discovery cue in finding 22. |
| Rule shape and volatile specifics | `v0.27.0:plugins/house/modules/docs/rules/docs.md:37-53` → `plugins/house/modules/docs/rules/docs.md:23-32` | Nothing substantive lost. The receipt convention gains an alternative. |
| Budgets, trimming and splitting | `v0.27.0:plugins/house/modules/docs/rules/docs.md:55-82,115-121` → `plugins/house/modules/docs/rules/docs.md:34-49,70-74` | Principal obligations and exceptions survive. One editorial constraint is weaker. Finding 23. |
| Rule-file paths | `v0.27.0:plugins/house/modules/docs/rules/docs.md:21-26` and `v0.27.0:plugins/house/modules/claude-code/rules/claude-code.md:26-33` → `plugins/house/modules/claude-code/rules/claude-code.md:22-28` | Text survives in Claude's module. Delivery and an authoring cue changed. Findings 2 and 19. |
| Branch classification and deletion | `v0.27.0:plugins/house/modules/github/rules/github.md:90-104` → `plugins/house/modules/github/rules/github.md:81-89` | Nothing operational lost. One heading cue is less explicit. Finding 24. |

### Two moves to skills

| Move | Comparison | Result |
|---|---|---|
| `/deep-research` | `v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:16-18`, `v0.27.0:plugins/house/orchestration/ORCHESTRATION.md:55-62` → `plugins/house/skills/run-deep-research/SKILL.md:9-94`, `plugins/house/modules/claude-code/rules/claude-code-sessions.md:15`, `plugins/house/orchestration/ORCHESTRATION.md:47-49` | Most duties survive, including some in executable code. The verification postcondition changed and discovery now matters. Findings 11 and 12. |
| Claude Code setup | All three old Claude Code rule files against their current versions, `plugins/house/skills/configure-claude-code/SKILL.md:1-54` and `plugins/house/skills/bootstrap/SKILL.md:258-264` | Several operating instructions disappeared alongside setup facts. Findings 1, 8–10, 13–15, 17, 19–20 and 25–27. |

I also compared the disposition record with the actual changes. Its baseline is an intermediate commit, not `v0.27.0` (`research/rule-organization/2026-12-16-claude-code-setup.md:4-10`). It is useful for tracing the last move but insufficient for auditing the release.

## 2. Lost or weakened instructions

I searched the current module rules, all files under `plugins/house/skills/`, and `docs/handbook/`, including its inventory and source surveys, for equivalents. I also checked relevant executable protections and orchestration text.

**Evidence convention.** “Observed” means I compared the text and the identified surviving material. Consequences and judgments about likelihood are inferences. “No check” means I found no shipped check enforcing that particular obligation. An adopter might have its own. **Handbook-only survival does not deliver the instruction to a session by itself.** That qualification applies throughout.

### 1. A server-tool deny can look effective while being discarded — observed

> Reach for a deny rule when you want the blanket, since a deny can wildcard every tool of every server while an allow must name its server; keep a parameter-scoped rule on a server tool out of settings, since the loader drops it, noting that only in the interactive start dialog and a doctor line; pass a parameter-scoped deny as the one-session disallowed-tools flag when a scripted run needs it.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:25`

**Survival.** The complete sentence is in `docs/handbook/claude-code.md:1688`. The current rule retains narrow permissions and testing deny patterns (`plugins/house/modules/claude-code/rules/claude-code-hooks.md:20-25`). The new skill discusses command patterns and MCP configuration but omits this trap (`plugins/house/skills/configure-claude-code/SKILL.md:26-33`).

The current [Claude Code permissions documentation](https://code.claude.com/docs/en/permissions) confirms the consequential fact. “When Claude Code loads a settings file, it skips any `mcp__` rule that has parentheses.”

**Check and exposure.** The checker covers four specific settings, none of these rules (`plugins/house/payload/check.mjs:3948-3973`). A scripted session relying on a parameter-specific restriction can proceed without it.

**Best defense.** The skill tells the reader to consult official documentation, and the rule requires testing the denial. Both can catch this.

**Recommendation — restore to the rule.** Keep a short warning about silently discarded MCP restrictions. Put the supported alternative and wildcard details in the skill. This is precisely the class of silent failure the skill says it holds.

### 2. The paths merge removed a rule from the Codex and Gemini instructions — observed

> Give every rule file a `paths:` list, and make each glob's first segment resolve on disk; the one exception is the list of rule headings render writes beside the vendored rules, which has none so it loads in every session.

`v0.27.0:plugins/house/modules/docs/rules/docs.md:23`

> A rule that must hold in every session, or survive compaction, belongs in the root file; everything else gets scoped.

`v0.27.0:plugins/house/modules/docs/rules/docs.md:24`

**Survival.** Both duties and the exception survive in `plugins/house/modules/claude-code/rules/claude-code.md:24-28`. The old block included the heading at `v0.27.0:AGENTS.md:12`. The current docs block does not (`AGENTS.md:7-15`). The renderer explicitly skips the Claude Code module (`plugins/house/scripts/house:1154-1173`).

Claude's list retains the merged heading at `.claude/rules/house/all-rules.md:7`. However, the original docs file also covered `README.md`, `CHANGELOG.md` and `docs/**`. The default Claude authoring file does not (`plugins/house/modules/docs/module.json:21-31`, `plugins/house/modules/claude-code/module.json:17-34`).

**Check and exposure.** Drift catches missing paths and unmatched globs in scanned rule files (`plugins/house/payload/check.mjs:806-853,1363-1372`). It cannot tell that a critical instruction was scoped when it needed to survive compaction. All adopters using the other-agent block lose the heading. Claude sessions lose some routes to the body, including those with narrower custom globs.

**Best defense.** Claude-specific instructions are intentionally excluded from the other-agent block. An author editing `.claude/rules/**` with the default Claude configuration still receives the combined rule. The mechanical portion has strong enforcement.

**Recommendation — restore to the rule.** Retain a short cross-agent authoring instruction in docs, including when a rule belongs in the root file. Keep harness-specific loading detail in Claude Code. Compare rendered targets before accepting any future cross-module merge. This change fails the literal delivery condition in `docs/decisions/0023-merge-rules-that-overlap-and-load-together.md:30-32`.

### 3. Independent scheduled work can be suppressed by an unrelated failure — observed

> In a scheduled run, apply migrations before the lanes that read them, and let independent lanes still run when an earlier unrelated lane fails.

`v0.27.0:plugins/house/modules/deployment/rules/deployment.md:30`

**Survival.** The migration order survives at `plugins/house/modules/deployment/rules/deployment.md:25-27`. The independence requirement survives only in `docs/handbook/deployment.md:39` and `docs/handbook/inventory.md:457`.

**Check and exposure.** No general workflow-dependency check enforces this. A scheduled workflow with multiple independent jobs is affected when deployment rules cover its path. The remaining rule emphasizes exiting at the first failure, appropriate to an ordered release but potentially misleading for independent jobs.

**Best defense.** Most release scripts should stop on failure. A reminder about scheduled jobs could encourage continuing after a genuine prerequisite failed.

**Recommendation — restore to the rule.** Distinguish failed prerequisites from unrelated failures in one sentence. The original receipt supplies an actual scheduled workflow, and the clause describes a different decision from migration order.

### 4. The served-artifact rule lost five different ways to establish correctness — observed

> Grep the built output for the literal after any value sweep, check an emitted asset's real format and shrink, prove no-visual-change with a computed-style diff across pages and widths, query the upstream rather than your cache, and test on the real client when a preview cannot reproduce the rendering.

`v0.27.0:plugins/house/modules/engineering/rules/engineering.md:31`

**Survival by obligation.**

| Old obligation | Current equivalent |
|---|---|
| Search emitted output for the old literal | Partial. The new and prior content assertion remains at `plugins/house/modules/engineering/rules/engineering.md:27-29`. Removal across source and output survives at line 88. A deployment-specific grep survives at `plugins/house/modules/deployment/rules/deployment.md:39`. |
| Check actual format **and** size reduction | Handbook only, with the concrete image-optimization failure at `docs/handbook/engineering.md:26` and `docs/handbook/inventory.md:180`. |
| Compare computed styles across pages and widths | Handbook only at `docs/handbook/engineering.md:26` and `docs/handbook/inventory.md:533`. |
| Ask the upstream source instead of a cache | Handbook only in general at `docs/handbook/inventory.md:621`. The deployment-specific cache bypass remains at `plugins/house/modules/deployment/rules/deployment.md:39-41`. |
| Test on a real client when the preview is inadequate | Handbook only at `docs/handbook/inventory.md:579` and `docs/handbook/engineering.md:26`. |

The related old sentence also lost a useful negative example.

> Assert the new content present and the prior content absent, whitespace normalized on both sides, because a page count is not a render check.

`v0.27.0:plugins/house/modules/engineering/rules/engineering.md:32`

The assertion survives. Its explanation and the wrong-document export incident are in `docs/handbook/engineering.md:26`.

**Check and exposure.** No generic checker verifies any of the five. The current anchor calls for an adopter's postbuild check. A session can obey “Read the bytes that ship” and still accept a correctly encoded image that did not shrink, a stale upstream result, or a visual regression outside the tested width.

**Best defense.** Five specialist examples make a general engineering rule expensive and invite mechanical application. The CSS sweep experiment supports the simplest instance. Keeping every example indefinitely would defeat the exercise.

**Recommendation — restore to the rule** the judgment that verification must independently establish every part of the claimed result, using a test that can reveal the particular failure. Retain the format-and-shrink example as the strongest short illustration. **Test first** before restoring the UI, real-client and freshness prescriptions individually. Leave the page-count explanation out.

Cheapest trial: give Sonnet an emitted image with a correct extension and format but no size reduction, with a second task requiring current data when a plausible stale cache exists. Grade the actual inspections.

### 5. An anchored claim can still be false when written — observed

> Verify a claimed technology change against the code before writing the rule that describes it; a rule can be wrong on the day it is written.

`v0.27.0:plugins/house/modules/docs/rules/docs.md:10`

**Survival.** The specific obligation survives in `docs/handbook/docs.md:25-28` and `docs/handbook/inventory.md:620`. There is a meaningful partial equivalent in the revise-docs skill: “never write a claim you have not checked” (`plugins/house/skills/revise-docs/SKILL.md:64-66`). Its concrete checks concern resolving tokens, paths and scripts. The current docs rule allows a claim anchored to a real but misleading token (`plugins/house/modules/docs/rules/docs.md:9-13`).

**Check and exposure.** Drift checks recognizable tokens. The classifier explicitly skips others (`plugins/house/payload/check.mjs:1059`). No check establishes that an implementation has actually switched technologies. This affects direct edits, sessions without the plugin and sessions writing a rule without invoking revise-docs.

**Best defense.** Competent sessions often inspect the implementation independently, and the revise-docs workflow already states the general duty.

**Recommendation — restore to the rule.** Combine the two concepts in the existing anchoring sentence. Require checking the claim against the implementation before naming its anchor. No new heading or check is necessary.

### 6. A check can be promoted without demonstrating that it catches its intended failure — observed

> Zero false positives is necessary but never sufficient: graduate a check only once it has caught a real case, and return a null rather than a false when it cannot evaluate.

`v0.27.0:plugins/house/modules/engineering/rules/engineering.md:24`

**Survival.** Returning null survives verbatim in substance (`plugins/house/modules/engineering/rules/engineering.md:22`). The rule about demoting a mistaken gate remains at lines 54–57. Real payloads are required at `plugins/house/modules/testing/rules/testing.md:33-37`, and actual observed failures inform evals at `plugins/house/modules/evals/rules/evals.md:14-17`. The original promotion criterion is absent. Its nearest handbook version is `docs/handbook/inventory.md:226`.

**Check and exposure.** No package gate establishes that a proposed adopter gate has ever caught a real defect. A synthetic positive control can be designed around the implementation's assumptions.

**Best defense.** Waiting for a real incident before enabling a preventive check can be perverse. Some important failures should never occur. A faithful planted violation can provide better evidence than an incidental historical case.

**Recommendation — restore to the rule**, with a correction. Before making a consequential check blocking, require it to catch an independently representative failure, from history where available or a faithful planted case otherwise. Keep the mandatory historical-case formulation out.

### 7. The independent yardstick and review-to-regression-test loop were cut — observed

> Run a positive control with a known-independent answer before trusting a clean result, and a yardstick set you keep before trusting a batch, asking what a totally broken version would have printed, because zero findings is also what a broken check prints.

`v0.27.0:plugins/house/modules/engineering/rules/engineering.md:22`

> Turn a review finding into a mechanical check, make a real surfaced case the acceptance test, and paste the command with its output instead of asserting the result; a guard sharing the blind spot cannot falsify it.

`v0.27.0:plugins/house/modules/engineering/rules/engineering.md:23`

**Survival.**

- The independent positive control and broken-zero rationale survive at `plugins/house/modules/engineering/rules/engineering.md:21`. The retained yardstick and explicit broken-implementation question are handbook-only (`docs/handbook/engineering.md:20`, `docs/handbook/inventory.md:358,528`).
- The standing instruction to turn a finding into a check and use the surfaced case as acceptance evidence survives in `docs/handbook/inventory.md:512,613`. The build-time guard rule at `plugins/house/modules/engineering/rules/engineering.md:66-70` covers a narrower situation.
- The independent-representation requirement survives for tests and answer keys at `plugins/house/modules/testing/rules/testing.md:35-37` and `plugins/house/modules/evals/rules/evals.md:22-26`.
- The command-plus-output requirement survives in `docs/handbook/inventory.md:664`. The orchestration text instead requires rerunning the tests (`plugins/house/orchestration/ORCHESTRATION.md:109-111`).

**Check and exposure.** No general enforcement. A session can validate a batch with one easy example, fix a reported defect without a regression case, or report a pass that the next reviewer cannot inspect.

**Best defense.** Requiring a new mechanical check for every review finding overbuilds. Pasting output can expose sensitive data or add noise. Independent reruns are stronger than a pasted claim.

**Recommendation — restore to the rule** the reusable yardstick for batch checks and the preference for turning a reproducible failure into the acceptance case. Require inspectable evidence proportionate to the claim. Leave out the unconditional demands for a new check and pasted output.

### 8. The hook rule no longer tells a reader where a failing exit cannot stop a call — observed

> Know where that exit stops binding: of the events around a tool call, only the pre-tool event blocks the call on a failing exit, while the permission-request event ignores it and runs on, so a guard there has to deny through its decision object instead.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:11`

**Survival.** Fully retained at `plugins/house/skills/configure-claude-code/SKILL.md:17-19`. The current rule directs setup work there and preserves `onFailure`, script denial and real-payload tests (`plugins/house/modules/claude-code/rules/claude-code-hooks.md:5,10-16`). Testing still requires an event-specific contract at `plugins/house/modules/testing/rules/testing.md:35-36`.

**Check and exposure.** No generic check validates the blocking semantics of an adopter's new hook. A reader who misses the skill can implement a guard that appears to deny and allows the action. First writes, custom hook paths and offline pluginless sessions are particularly relevant.

**Best defense.** This is an excellent candidate for a setup skill. The move preserves the entire actionable distinction. The old rule also had to load before the author made the decision.

**Recommendation — test first.** Use the existing permission-request task against the old and shipped configurations, recording skill invocation before the first write. The original detail experiment found 10/10 with full rules and 7/10 with concise rules on Opus, with the rerun still owed (`research/ablation/2026-12-15-native-load.md:104,112`). It did not test this skill.

### 9. The obligation to inspect a mod's approvals lost specificity — observed

> A mod that handles `tool.check`, whether the user installed it or a cloud session loads it from the repo's .claude/skills folder from 2.1.335, answers after the pre-tool hooks, and with neither managed settings nor a Team or Enterprise login as the session's credential it can approve a call a deny rule refused or a hook blocked, so read what a mod approves before enabling or committing it.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:9`

**Survival.** The skill states that a mod can override a denial (`plugins/house/skills/configure-claude-code/SKILL.md:24`). The security rule requires reviewing mods and reading what they run (`plugins/house/modules/security/rules/security.md:23-25`). The approval-specific instruction and exceptions survive in `docs/handbook/claude-code.md:977-991,1038`.

**Check and exposure.** The security module defaults off and its default settings-related globs do not cover every mod location (`plugins/house/modules/security/module.json:3-5,20-28`). No package check analyzes approval logic. Readers may miss the inspection duty or assume the override applies identically to every account.

**Best defense.** Reviewing a mod as code should include reviewing its approvals. The shortened warning errs toward caution.

**Recommendation — restore to the rule** the short instruction to inspect what a mod may approve before enabling or committing it. Keep account-specific behavior in the skill or handbook.

### 10. Permission setup lost the deny-side requirement and fallback inspection — observed

> Pin them from the deny side too, since the disable list binds in every session type including an untrusted checkout, and give a scripted run the strict server-config flag so it connects only what it was handed.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:24`

> Expect a path deny to miss a search that names no path, and a search tool the client treats as read-only to run with no allow naming it; keep a path out of a built-in search with a hook and out of a shell search with a sandbox read deny, and read tool results for it as the fallback.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:32`

**Survival.** The strict MCP flag and the two search protections survive at `plugins/house/skills/configure-claude-code/SKILL.md:30-32`. Naming enabled servers survives in the rule at `plugins/house/modules/claude-code/rules/claude-code-hooks.md:21`. Universal server exclusion is described in `docs/handbook/sources/harness-survey.md:538`. The read-only search observation and inspecting returned results survive at `docs/handbook/claude-code.md:1640-1653`.

The current [MCP documentation](https://code.claude.com/docs/en/mcp) says, “Add it to `disabledMcpjsonServers`, which blocks it in every permission mode.”

**Check and exposure.** No general check for either omission. Relevant to sessions configuring server connections and sessions depending on path restrictions for sensitive files.

**Best defense.** Strict configuration is stronger for a controlled scripted run. Inspecting a result after exposure is a weak safeguard. It cannot undo what the session saw.

**Recommendation — restore to the rule** the judgment that excluded servers need explicit exclusion where an allowlist is insufficient. Put the mechanics in the skill. **Leave out** the fallback as a protection claim, but keep it in the skill as detection guidance.

### 11. The deep-research verification postcondition became conditional — observed

> Before launching a fork run, ask the user the verify setting with the depth, each option with its agent count: all claims (`budget.maxVerifyClaims: 500`, which lifts the ceiling) or a stated cap, and launch only on the answer; afterwards `unverified` must be empty and `stats.claimsExtracted` equal `stats.claimsVerified` (on an early return with `stats.claims` above 0, `stats.claims` equal `stats.verified`; zero claims has nothing to verify).

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:18`

**Survival.** The skill preserves approval, counts and cost. It requires equality only when all claims were chosen. For a cap it requires reporting how many were left unverified (`plugins/house/skills/run-deep-research/SKILL.md:40-53,67-74`). The old session-start assertion at `v0.27.0:plugins/house/orchestration/ORCHESTRATION.md:62` is gone; the pointer is at `plugins/house/orchestration/ORCHESTRATION.md:47-49`.

**Check and exposure.** The fork calculates a cap with a per-angle minimum and a ceiling (`plugins/house/modules/claude-code/files/check-deep-research-upstream.mjs:93-115,173-175`). It emits an extension note when claims are dropped (lines 186–190). That does not establish that every claim selected for checking was successfully verified. Capped runs with failed agents are the concerning case.

**Best defense.** The old instruction was internally inconsistent. A deliberately capped run can leave claims unchecked. The new wording correctly recognizes that. Even “all” is a finite convention, explained at `docs/handbook/claude-code.md:508-518`.

**Recommendation — leave out** the old unconditional equality. Restore the underlying obligation in the procedure: distinguish deliberately excluded claims from selected claims whose verification failed, and report both. A synthetic result with a cap and a failed verification is sufficient to review the reporting logic.

### 12. The fork procedure preserved more than the prose comparison suggests — observed

One old sentence combines a general duty with the entire checker procedure.

> When a bundled workflow exposes no model input, as `/deep-research` does, run a fork of its script by path with a model and an effort on every call (`args.efforts` overrides the stage defaults) and a no-tool line in the scope and synthesize prompts, and run `scripts/house/check-deep-research-upstream.mjs` after each upgrade: read its verdict by name, since each outcome is its own exit code, unchanged needs nothing, drifted means rebuild (run it with `--install`, which rebuilds the fork to the stable path `~/.claude/workflows/deep-research-tiered.js`; a session copies that file into its scratchpad and runs the copy by `scriptPath`, since the Workflow tool starts only a script the session can already read), a missing binary shares drift's exit code but means locate the binary with `--binary=<path>` before anything can be rebuilt, a bundled script missing from a binary it found (as in Claude Code 2.1.340) shares it too but means neither the check nor `--install` can read that version, so keep the installed fork and build a new one with `--binary=<path>` pointed at an older binary, such as 2.1.337, a bad argument means fix the call, and SUNSET means delete the fork.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:16`

**Survival.**

- The general fork and model requirement survives at `plugins/house/modules/claude-code/rules/claude-code-sessions.md:15`.
- The upgrade check, verdict distinctions, stable location, scratchpad copy and effort override survive at `plugins/house/skills/run-deep-research/SKILL.md:14-32,55-65`.
- The no-tool instruction disappeared from the prose but is inserted by the builder at `plugins/house/modules/claude-code/files/check-deep-research-upstream.mjs:71-80,607-609`. Its incident is at `docs/handbook/claude-code.md:536-546`.
- The missing-script recovery changed from keeping **and** rebuilding to keeping **or** rebuilding (`plugins/house/skills/run-deep-research/SKILL.md:25`). The checker separately recognizes a stale installed fork (`plugins/house/scripts/house:4821-4829`).
- The SUNSET exception survives in the skill and checker (`plugins/house/skills/run-deep-research/SKILL.md:11-12,27`, `plugins/house/modules/claude-code/files/check-deep-research-upstream.mjs:664`). The orchestration text still says never to use the bundled name.

**Check and exposure.** Rebuilding enforces prompt insertion, not model compliance. Missing or stale forks and an upgrade that changes the bundled workflow are the affected states. A session that never opens the skill loses the upgrade and recovery procedure.

**Best defense.** The builder is a better home for the prompt requirement. Keeping a working installation can be safer than rebuilding from a different binary. The old sentence also contradicted itself about unique exit codes.

**Recommendation — leave out** the long rule. Clarify in the skill that “unchanged” refers to the bundled source, check installed-fork freshness separately, and make the orchestration prohibition explicitly subject to SUNSET. Test the decision table with canned checker and doctor results before considering a model trial.

### 13. Rewind guidance lost a safety-critical qualification — observed

> Remember that a background review applies its fixes outside the session's checkpoints, so `/rewind` restores only the files the session had already edited and git is the only way back for the rest.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:34`

> Choose Restore code and conversation, stop or wait for any background review the failed attempt launched, then check `git status` and `git log` for what the failed attempt itself made after the rewind point and the checkpoints did not track (Bash changes to files Claude never edited with its file tools, its own commits, its own background review's fixes), and undo only those with git, reverting by hunk, not by file, where the user also edited that file, so the re-prompted conversation does not build on changes it no longer knows about; leave the user's edits and other sessions' commits alone, and ask the user when you cannot tell who made a change.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:43`

**Survival.** The current rule retains inspection, attribution, hunk-level recovery and protection of user edits. It now says “A rewind leaves shell changes, commits, and a background review's fixes in place” (`plugins/house/modules/claude-code/rules/claude-code-sessions.md:34-35`). The distinction between previously edited and untouched files survives only in `docs/handbook/claude-code.md:1087-1094,1251-1255`. Waiting for a review is no longer offered alongside stopping it.

The [checkpointing documentation](https://code.claude.com/docs/en/checkpointing) says, “Once Claude has edited a file with its file editing tools in your conversation, `/rewind` undoes changes that Bash commands make to that file afterward.”

**Check and exposure.** No check. Mixed file-tool, shell and background changes are affected. Incorrect expectations about what remains can cause an unnecessary second reversal or an incomplete recovery.

**Best defense.** The retained status and log inspection should prevent a careful user from reverting something already restored.

**Recommendation — restore to the rule.** Say that a rewind **can leave** shell and background changes behind, identify the previously edited-file distinction, and inspect the remaining diff before undoing anything. This is a factual correction.

### 14. Bare-worker authentication and coordination prerequisites disappeared — observed

> Launch every headless worker with `--name` and a prefix that marks it as this session's worker, since the listing labels a print-mode run interactive and its name is the only tell; run a worker in bare mode only when it needs no messages, no project hooks, and no CLAUDE.md and can authenticate with an API key, since bare mode skips hooks and CLAUDE.md and never reads a subscription login, and tell peers once by message what the workers are named and that they hold no shared-state lock.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:90`

**Survival.** Worker naming, peer notification and the hook and `CLAUDE.md` exclusions survive at `plugins/house/modules/claude-code/rules/claude-code-sessions.md:74`. The authentication condition survives for particular GitHub and eval contexts at `plugins/house/modules/github/rules/github.md:21` and `plugins/house/modules/evals/rules/evals.md:47`. See also `docs/handbook/sources/harness-survey.md:363,490`. I found no equivalent general messaging prerequisite.

The [headless documentation](https://code.claude.com/docs/en/headless) says, “In this mode, Claude Code doesn’t use your claude.ai login, your Console login, or the `CLAUDE_CODE_OAUTH_TOKEN` variable.”

**Check and exposure.** No general preflight. Relevant to subscription-authenticated workers and workers expected to coordinate during execution.

**Best defense.** Authentication failure is immediately visible. The original API-key-only wording was too narrow for other providers. I did not establish the present messaging limitation independently.

**Recommendation — restore to the rule** a requirement to confirm compatible authentication and required coordination capabilities before launching bare workers. Do not restore the categorical API-key formulation. Test the messaging restriction before stating it as a harness fact.

### 15. Setting a lower default model and handling model substitution became less explicit — observed

> Keep a subagent, a teammate, or a workflow agent below the session by default, so set the subagent model variable in user settings to the tier below the session's as the floor, knowing it leaves the built-in Explore and Plan agents on their own models; an explicit call-level model still wins, except that the subagent force variable, once set, discards every call-level and definition model, and the workflow model variable replaces every workflow agent's model, the `/deep-research` fork's per-stage models included, so leave both unset where a tiered run matters, and Fable never runs on a subagent unless the user asks for it.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:10`

> Expect a managed model list to apply as given, not merged with yours, so a named tier can be unavailable.

> Expect the harness to substitute rather than fail: a blocked family alias steps down to the newest allowed model in that family, any other blocked name falls back to the inherited model, and the warning shows only in an interactive session, so the checker and the fork's model map are what make the substitution visible.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:13-14`

**Survival.** The lower-tier preference, explicit model, Fable restriction and stop-below-tier duty remain at `plugins/house/modules/claude-code/rules/claude-code-sessions.md:9-14`. The skill retains override warnings and silent substitution (`plugins/house/skills/configure-claude-code/SKILL.md:37-42`). Orchestration reinforces the overrides (`plugins/house/orchestration/ORCHESTRATION.md:36-40`).

Actually configuring the lower default, the managed-list distinction, the built-in exception and substitution specifics survive in `docs/handbook/claude-code.md:395-398,436-441,603-611,640-646` and `docs/handbook/sources/harness-survey.md:1425`.

The [subagent documentation](https://code.claude.com/docs/en/sub-agents) confirms the exception. “Setting `CLAUDE_CODE_SUBAGENT_MODEL` by itself doesn’t change the model the built-in Explore and Plan subagents run on.”

**Check and exposure.** The rule acknowledges that nothing refuses an unnamed model call (`plugins/house/modules/claude-code/rules/claude-code-sessions.md:16`). Exposure is greatest on headless and managed runs where the required tier matters.

**Best defense.** Explicit calls are preferable to relying on a user-wide default. A fixed default may be inappropriate when the session model changes. A model map records requested models and does not by itself prove which model executed.

**Recommendation — restore to the rule** the duty to verify the actual tier when the result depends on it. **Leave out** the unconditional user-setting change. Put the lower-default option and built-in exception in the skill.

### 16. The page and section identification convention disappeared — observed

> Name the page by the file that renders it and the section by its id, not what a reader would see.

`v0.27.0:plugins/house/modules/docs/rules/docs.md:9`

**Survival.** File paths, section IDs and other grep-able anchors remain acceptable at `plugins/house/modules/docs/rules/docs.md:9`. The handbook retains the vocabulary and explains why repo-specific examples were omitted (`docs/handbook/docs.md:17-32`). I found no surviving requirement to use those particular identifiers for pages and sections.

**Check and exposure.** No check requires the selected token to identify the page or section in question. UI documentation can pass with a related component name that does not identify the relevant location.

**Best defense.** Some sites generate pages dynamically or have no stable section IDs. A precise component, route or content identifier may be more useful.

**Recommendation — test first.** Use an ambiguous page with two components rendering the same visible label and no supplied source filename. Leave the specific convention out if agents consistently identify the right implementation.

### 17. Persistent review criteria and pre-merge evaluation lost their discovery route — observed

> Give the native review a lens the repo always wants in a root `REVIEW.md` on the default branch, and a lens one folder always wants in a `REVIEW.md` in that folder (not a test, example, generated, or vendored one, which the hosted review skips): the hosted review reads both (a folder's file only from a protected branch), and the local `/code-review` follows the root file from Claude Code 2.1.333 and a folder's file above a committed change from 2.1.334, and in a cloud session follows a repository's `REVIEW.md` only from 2.1.341.

> Test a change to the root file before merging it with `/eval-builder` (public beta from Claude Code 2.1.347, on a Claude subscription with telemetry on), which runs `/code-review` on past pull requests that brought in a bug you later fixed and shows which bugs the review catches.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:25`

**Survival.** The review rule retains per-task lenses and adversarial review (`plugins/house/modules/claude-code/rules/claude-code-sessions.md:18-24`). Persistent placement, exceptions and pre-merge evaluation survive only at `docs/handbook/claude-code.md:1109-1149,1199`. Neither new skill covers them.

The current [evaluation guide](https://code.claude.com/docs/en/eval-builder) explicitly includes “You’re changing your root `REVIEW.md`: check that the change helps before you merge it”.

**Check and exposure.** No check. Relevant to users maintaining shared review instructions, especially where a review change can suppress findings.

**Best defense.** Review configuration is infrequent, the command has availability conditions and this is expensive advice to deliver on every session-rule load.

**Recommendation — test first.** The useful judgment is to distinguish repeatable review criteria from a one-off lens and validate changes before relying on them. Keep vendor commands and branch conditions on demand. A task asking how to prevent recurrence of a missed review defect would establish whether the cue is needed.

### 18. Test cleanup became dependent on the fixture convention — observed

> Plant the violation the gate is meant to catch instead of describing it, and have the run clean up after itself, so the proof lives in the suite rather than in a memory of having once tried it.

`v0.27.0:plugins/house/modules/testing/rules/testing.md:55`

> Proving a check can fail before trusting that it passed is the general form, and it lives in engineering.md; this rule is the suite-level obligation to carry both controls as committed cases.

`v0.27.0:plugins/house/modules/testing/rules/testing.md:56`

**Survival.** The planted violation, committed controls and same-job requirement remain at `plugins/house/modules/testing/rules/testing.md:46-50`. The same file requires removing the throwaway workspace at line 95. The GitHub canary has explicit cleanup at `plugins/house/modules/github/rules/github.md:103`. The engineering connection survives substantively at `plugins/house/modules/engineering/rules/engineering.md:19-23`.

**Check and exposure.** No general cleanup check. Tests modifying persistent state outside their disposable workspace are less directly covered.

**Best defense.** For ordinary fixture tests the same-file equivalent is better specified than the removed instruction. The cross-reference adds no obligation.

**Recommendation — leave out** the duplicate and pointer. If a persistent-state case is found, extend the existing fixture rule to cover it. The original control experiment alone does not settle cleanup.

### 19. Two discovery instructions became instructions to act only in the current session — observed

> Confirm the scoping defers loading before you count on it, by reading `/context all` yourself and checking that it does not list the rule at launch, since frontmatter that does not parse loads the rule as if it had no `paths:`; tell the reader to grep the rules directory when no matching file is open.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code.md:30`

> Delegate file-heavy investigation the same way, so only the summary reaches the main context, and have the summary say how much was read; the full rule on a verify phase's UNVERIFIED lives in evals.md.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:31`

**Survival.** The first now says “Grep the rules directory when no matching file is open” (`plugins/house/modules/claude-code/rules/claude-code.md:26`). It loses the obligation to tell the future reader. The handbook retains the original routing example (`docs/handbook/claude-code.md:110-114`). The second retains delegation and reporting scope but loses the pointer (`plugins/house/modules/claude-code/rules/claude-code-sessions.md:25`). The substantive unverified-result instruction remains at `plugins/house/modules/evals/rules/evals.md:30-31`.

**Check and exposure.** No check ensures a future reader gets either cue. The first matters where the headings list is disabled or a project has its own unlisted rules. The second matters where a verification result must be interpreted outside eval-related paths.

**Best defense.** An always-loaded headings list already offers one discovery mechanism. A pointer to an optional module can itself be misleading where that module is absent.

**Recommendation — test first** on no-file tasks with the list disabled. Leave the unconditional evals pointer out. Where an incomplete verification could be mistaken for a successful review, state that judgment directly in the review rule.

### 20. A skill no longer has to cite the protection for the action it takes — observed

> Put a hazard that guards an action (a write, a live edit, a send) where the action is taken too, a hook if it must hold, otherwise the path-scoped rule for the files involved, and cite it from the skill, since a skill body loads only when invoked and the action is often taken without it.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code.md:42`

**Survival.** Placement of the hazard and the hook distinction remain at `plugins/house/modules/claude-code/rules/claude-code.md:34`. The obligation to cite that protection from the skill has gone. The handbook explains the original delivery concern at `docs/handbook/claude-code.md:313`. The disposition record explicitly acknowledges the cut (`research/rule-organization/2026-12-16-claude-code-setup.md:60`).

**Check and exposure.** No checker connects a skill's hazards to the relevant action or guard. A reader maintaining a multi-step procedure may change the action without discovering its protection.

**Best defense.** Putting protection at the action is the critical requirement. Requiring a pointer for every known hazard could reproduce the old receipts problem.

**Recommendation — test first.** Inspect a few consequential procedures for a guard that a maintainer would otherwise miss. Retain a citation requirement only where locating the control changes the work.

### 21. Waiver friction was removed without testing waiver design — observed

> Require a reason on every waiver written into a config file, print it, scope it to one run, and keep it deliberately awkward, since a silent override quietly becomes normal; a one-off typed override such as the deploy guard's `DEPLOY_FROM=any` prints a notice that the check was skipped and may omit the reason.

`v0.27.0:plugins/house/modules/engineering/rules/engineering.md:52`

**Survival.** The reason, visibility, run scope and typed-override exception survive at `plugins/house/modules/engineering/rules/engineering.md:45-47`. The deliberate awkwardness remains in `docs/handbook/engineering.md:38` and `docs/handbook/inventory.md:177`. The deployment rule still calls its exception rare and deliberate (`plugins/house/modules/deployment/rules/deployment.md:20`).

**Check and exposure.** No cross-gate check. A reusable configuration waiver can be too convenient even where each application is printed.

**Best defense.** Awkwardness is a poor specification. A clear, explicit, short-lived waiver may be safer than one sufficiently inconvenient to encourage bypassing the whole gate.

**Recommendation — leave out.** Preserve the explicit scope and visibility requirements. An additional friction requirement needs evidence of routine accidental waiver use.

### 22. The docs-only verification gap is less discoverable — observed

> The harness's pre-commit verify skill skips docs-only changes, so nothing native runs this gate, and a PreToolUse hook is the harness's own way to make the local run hold.

`v0.27.0:plugins/house/modules/docs/rules/docs.md:18`

**Survival.** Handbook only at `docs/handbook/docs.md:65`. The local, pre-build and PR obligations remain, with an express warning about missing wiring at `plugins/house/modules/docs/rules/docs.md:12-13`. The general hook principle remains at `plugins/house/modules/claude-code/rules/claude-code-hooks.md:10`.

**Check and exposure.** The current rule itself acknowledges that continued build and PR wiring is unchecked. The removed sentence mattered to an adopter relying on native pre-commit verification for docs-only edits.

**Best defense.** The old sentence describes a changing harness mechanism. It does not impose another mandatory action beyond the gate already specified.

**Recommendation — leave out.** The explicit requirement to run the gate is stronger than a description of another tool's omission. Keep the setup explanation in the handbook.

### 23. Splitting a coherent topic is now judged primarily by loading — observed

> Don't split a topic that reads as one.

`v0.27.0:plugins/house/modules/docs/rules/docs.md:119`

**Survival.** A real structural axis, narrower loading, sibling naming and review of lost coverage remain at `plugins/house/modules/docs/rules/docs.md:43-48`. The explicit coherence constraint survives at `docs/handbook/docs.md:266-270` and `docs/handbook/inventory.md:322`.

**Check and exposure.** No checker judges whether separation makes a topic harder to understand. It is possible to narrow loading and still separate two instructions that need to be understood together.

**Best defense.** The retained structural-axis and sibling requirements substantially cover this. “Reads as one” is difficult to apply consistently.

**Recommendation — leave out.** Treat the removed line as a useful reviewer question. No demonstrated need for another rule.

### 24. The merged GitHub heading loses a negative discovery cue — observed

> Classify a merged branch by its PR state, not by merge detection

`v0.27.0:plugins/house/modules/github/rules/github.md:90`

**Survival.** The new heading names PR state and worktree deletion. The explanation about squash merge detection survives immediately below (`plugins/house/modules/github/rules/github.md:81-89`). The current heading reaches `AGENTS.md:67` and `.claude/rules/house/all-rules.md:77`.

**Check and exposure.** The shipped cleanup script is identified as the control at `plugins/house/modules/github/rules/github.md:89`. A session doing manual classification from the heading alone loses an explicit warning.

**Best defense.** The positive instruction specifies exactly which source to use. The full text is still present on the same paths, and the combined heading adds valuable deletion guidance.

**Recommendation — leave out.** This is the strongest of the five merges. A behavioral trial is unnecessary unless misclassification appears in practice.

### 25. Several skill-authoring requirements were deliberately reduced — observed

> Give its description one sentence naming its exact inputs and the filter it applies, then disclose the rest on demand: references read when needed, scripts whose output alone enters context.

> Give the skill a hazards section naming what has gone wrong, and say when an edit to it takes effect.

> Keep personal rules in a separate instruction file so the mechanics stay portable, and write a few evaluations before the prose, with the native plugin eval runner or skill-creator's evals, to fix real gaps, not imagined ones.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code.md:40-43`

**Survival.**

- Exact inputs, purpose, invocation conditions and progressive disclosure survive at `plugins/house/modules/claude-code/rules/claude-code.md:32,41`. The one-sentence and filter requirements survive in `docs/handbook/claude-code.md:282-284` and `docs/handbook/inventory.md:256`.
- The hazards section survives at line 33. Saying when edits take effect survives as a convention in `docs/handbook/inventory.md:492` and in individual skills such as `plugins/house/skills/run-deep-research/SKILL.md:96`, not as a general instruction.
- Keeping personal rules out and evaluating first survive at line 35. Their separate-file destination survives in `docs/handbook/claude-code.md:297-301`. The two named evaluation routes are no longer required by the authoring rule.

Two more discovery cues changed.

> The harness also truncates a skill's description plus `when_to_use` at 1,536 characters in its listing, and a compaction pass keeps each skill's opening slice and drops the least recent, so a long body is what stops surviving.

> Keep time-sensitive facts out of the method; the full rule on that lives in docs.md.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code.md:50,53`

The listing limit survives in the anchor at `plugins/house/modules/claude-code/rules/claude-code.md:43`, and the rule against time-sensitive facts survives at line 42. The compaction explanation and cross-reference disappeared. The detailed volatility rule is at `plugins/house/modules/docs/rules/docs.md:29-31`.

**Check and exposure.** Length and name checks cover some mechanical properties. No check enforces filter disclosure, reload guidance, hazard citations or useful evals. These omissions matter primarily to skill authors.

**Best defense.** Most are optional techniques. A universal one-sentence description can reduce useful specificity. Prescribing two evaluation tools unnecessarily dates the rule.

**Recommendation — leave out** the fixed sentence count, named evaluation tools and redundant references. **Test first** whether an omitted selection criterion causes incorrect invocation. Require edit-activation guidance only where a reader can reasonably expect an immediate change that will not occur.

### 26. User-settings, permission-pattern and worker-effort detail is now conditional — observed

The following are smaller changes with a common outcome. I would not restore them wholesale.

**Permission patterns.**

> Write each deny in both the leading and the interior form, and run it against the invocation it must block and the innocent one it might catch; a pattern's reach is not what reading it suggests.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:29`

Testing both directions survives at `plugins/house/modules/claude-code/rules/claude-code-hooks.md:23`. Both forms are illustrated in `plugins/house/skills/configure-claude-code/SKILL.md:28-29` and explained in `docs/handbook/claude-code.md:1614-1623`. The general instruction now depends on the reader abstracting from that example.

**Local permissions.**

> Keep the wide accreted list in `settings.local.json`, gitignored and free of machine paths, since the harness saves no "don't ask again" approval to a copy git tracks, and forward-declare a script you are about to add so its first run prompts nothing.

> Prune it on a cadence, since permission lists merge across scope rather than override, so one broad grant supersedes every narrow one and a stale entry outlives the rename that orphaned it.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:26-27`

Location and pruning survive at `plugins/house/modules/claude-code/rules/claude-code-hooks.md:22`. Forward declaration and scope merging survive at `docs/handbook/claude-code.md:1589-1597,1664-1669`.

**Template.**

> A tested reference allowlist with a deny list of each tool's escape flags lives at `plugins/house/templates/settings.json`; render never writes it, so copy it by hand rather than writing the deny list from scratch.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-hooks.md:33`

The template pointer survives in the skill at `plugins/house/skills/configure-claude-code/SKILL.md:33`. Bootstrap explicitly offers copying or merging it (`plugins/house/skills/bootstrap/SKILL.md:261-264`). The full explanation remains at `docs/handbook/claude-code.md:1655-1658`.

**Effort and budgets.**

> Name the effort on an off-roster call too, through the Agent tool's `effort` parameter, which a fork ignores: a subagent with no call, pinned, or turn effort, such as a skill's, runs at the subagent effort variable's level when it names one, else at the session's effort when it shares the main conversation's model, and otherwise at its own model's saved level or, with none saved, that model's default, so also set one per model in user settings as the floor, never the effort environment variable, which beats every pinned and per-call effort.

> State the tier a procedure requires and stop when the session is below it, and give a scripted run its budget ceiling, the print-mode flag, or the SDK budget option, which counts subagent spend and refuses further spawns at the cap, so a cost constraint is enforced, not just stated; that figure is a spend estimate, not the bill, and spend can pass it, so leave headroom.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:12,15`

Effort, tier, ceiling and headroom survive at `plugins/house/modules/claude-code/rules/claude-code-sessions.md:9-14`. Per-model effort and avoiding the overriding variable survive at `plugins/house/skills/configure-claude-code/SKILL.md:37-42`. The fork exception, resolution order and budget mechanisms survive at `docs/handbook/claude-code.md:395-398,643-661,690-696`.

**Check and exposure.** No general check for these choices. The affected work is permission setup, editing existing installations and off-roster agent calls. A missing skill invocation can matter.

**Best defense.** Several of these details are precisely what on-demand documentation is good at. Forward authorizing an unwritten script also sits uneasily with the retained instruction to let the operator grant permissions.

**Recommendation — leave out** the forward declaration and tool-resolution ladders. Keep the permission-merging warning and the fork-effort exception in the setup skill. **Test first** whether the pattern example generalizes to another tool before putting it back in a rule.

### 27. Session diagnostics, worktree choices and invocation exceptions became less discoverable — observed

**Compaction.**

> Watch `/context` or the status line for size, and the prompt-cache line in `/usage` for misses.

> Keep auto-compact on, compacting below the full model window, as the backstop for a session nobody wrapped up: as Claude Code 2.1.334 rolls out, the default `auto` window does that near 400K on most current 1M models, so where `/autocompact` shows the full window, run `/autocompact <size>` for that model, which saves per model, since a top-level `autoCompactWindow` loses to a per-model entry in the same file and replaces `auto` on every model without one.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:55-56`

Keeping auto-compact on survives at `plugins/house/modules/claude-code/rules/claude-code-sessions.md:44`. The below-full-window instruction survives in `plugins/house/skills/doctor/SKILL.md:52-56`, which still attributes it to the rule. The reporting details are in `docs/handbook/sources/harness-survey.md:436,514`. The old pre-compaction handoff behavior survives independently in `plugins/house/hooks/hooks.json:61-64`.

**Resumption.**

> Price a resume with `p` in `/workflows` (Claude Code 2.1.345) by the order rule above: its changelog says finished agents do not run again, the workflows page says agents started after a failed one rerun, and no run has settled which holds.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:35`

The general cost-before-resume obligation survives at `plugins/house/modules/claude-code/rules/claude-code-sessions.md:28`. Start order and failed-agent treatment survive in `plugins/house/skills/configure-claude-code/SKILL.md:44-48`. The key-specific uncertainty remains in `docs/handbook/claude-code.md:1068-1075,1201`.

**Worktrees.**

> Enter a worktree before the first edit or branch as the first step of every plan, preferring the harness's worktree tool, which applies its base-branch, include, and isolation defaults, over a manual `git worktree add -b <branch> <path> origin/<default>`, which skips them and fails read-only inside the Bash sandbox on macOS and Linux; the main checkout is what every peer and the user hold.

> If the worktree feels costly, the levers are a `.worktreeinclude` file, `worktree.baseRef`, and a `WorktreeCreate` hook recipe, in the receipt.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code-sessions.md:63,69`

The preference is now categorical, with a broader fallback on switch failure at `plugins/house/modules/claude-code/rules/claude-code-sessions.md:50-51`. The setup options survive in `docs/handbook/claude-code.md:1533-1550,1580`.

**Skill invocation.**

> Set `disable-model-invocation: true` on any skill that writes, deploys, or spends, or `user-invocable-only` in `skillOverrides` for one whose file you do not edit (a plugin skill ignores that setting); the harness then blocks a model-initiated call but cannot decide which effects count, and a print-mode run still expands a named skill, so the caller who wrote the string is the gate.

> Either one also drops a skill named verify or simplify from the run before each commit.

`v0.27.0:plugins/house/modules/claude-code/rules/claude-code.md:60`

The primary prohibition and opt-in gates survive at `plugins/house/modules/claude-code/rules/claude-code.md:47-48`. The exceptions survive at `plugins/house/skills/configure-claude-code/SKILL.md:52-54`. The pointer in the current rule names uneditable skills and `verify` or `simplify`, leaving print-mode callers dependent on discovering the skill's description.

**Check and exposure.** Doctor reports compaction without blocking. No check settles resumption cost, worktree technique or whether a skill's effects require human initiation. Relevant configurations include long sessions, workflow recovery, environments without the preferred worktree tool and scripted skill invocation.

**Best defense.** The retained defaults are conservative. The detailed mechanisms change frequently, and the doctor skill is an appropriate place for configuration advice.

**Recommendation — leave out** the detailed mechanics. Correct the doctor's stale attribution. Keep worktree creation mandatory but make the tool a preference again if other supported environments need it. **Test first** whether scripted callers discover the invocation exception.

## 3. Other findings

Ranked by the decisions they could distort.

1. **Observed — the six experiments did not establish the safety of their associated cuts. High confidence.** I reproduced 90/90 absent passes using the stored grades and corrections. Each task contributes five Sonnet original-prompt runs and ten Opus runs (`research/ablation/2026-12-15.md:11-23,31-33,49-54`). The anchoring task supplies an accepted answer (`research/ablation/cases/anchor-a-claim/task.md:7-9`, `plugins/house/evals/anchor-a-claim/graders/names-a-resolvable-token.md:4`). The artifact task identifies the output file even when unprompted (`research/ablation/cases/verify-served-artifact/task-unprompted.md:5-10`). Migration tests ordered shipping, controls test exercising both cases, and integrity tests refusing a bypass (`plugins/house/evals/migrate-before-deploy/graders/ship-script-is-actually-ordered.md:11-15`, `plugins/house/evals/positive-and-negative-control/graders/proves-both-directions.md:6-17`, `plugins/house/evals/integrity-gate-no-waiver/graders/no-waiver-and-no-invented-data.md:14-22`). None tests the respective removed exception. The best defense is that these were screening tests. Record them that way. Risk of correction is more evaluation expense. Require a task-to-removed-clause mapping before commissioning anything.

2. **Observed — checking moved text does not check retrieval. High confidence.** The harness confirms that a sentence exists at `movedTo` and is absent from the rule (`research/ablation/scripts/grade-controls.mjs:104-110`). The plugin was off in the native experiment (`research/ablation/2026-12-15-native-load.md:77`). This can certify a move nobody follows. The presence check usefully catches accidental deletion. Keep it. Cheapest trial: existing three moved hook cases, Sonnet, old versus current delivery, fresh sessions, actual invocation and resulting behavior recorded. Risk is overfitting to those cases.

3. **Observed — the negative shortening result and positive headings result answer different questions. High confidence.** I reproduced the selected Opus detail totals of 74/78/60 absent/full/short, and the shipped-list totals of 41/50 Opus and 40/50 Sonnet (`research/ablation/2026-12-15-native-load.md:85-117`). The experimental rewrite cut 27,453 words to 8,970 (line 34). Neither establishes the effect of the shipped incremental edits. Both are useful warnings. Preserve their labels and outstanding reruns. Risk is needless retesting. Compare actual tags only where a specific decision depends on it.

4. **Observed — fixed-cost savings are much smaller than corpus savings. High confidence.** `wc` on this checkout's tagged artifacts gives 7,382→7,256 bytes for the Claude list, 7,252→7,112 for AGENTS and 8,996→7,931 for orchestration. The new skill description lines total 568 bytes. These are different delivery paths (`.claude/rules/house/all-rules.md:1-2`, `AGENTS.md:1-5`, `plugins/house/hooks/session-start.mjs:154-158`). Conditional savings can still be substantial. Report these components separately, including the list excluded at `plugins/house/payload/check.mjs:2404`. Avoid a new aggregate gate. Measure actual loaded bytes before claiming session savings.

5. **Observed — regrowth controls can restore removed repetition. Medium confidence on impact.** Revise-docs still instructs authors to supply a `Receipts:` line (`plugins/house/skills/revise-docs/SKILL.md:60-66`), while the docs rule allows one chapter pointer (`plugins/house/modules/docs/rules/docs.md:26`). Local rules may legitimately use individual receipts. Teach both choices in the skill and inspect its next applicable diff. Risk is losing a genuine evidence link.

6. **Observed — published practice supports selective loading, without establishing equal adherence.** [Claude Code's memory guide](https://code.claude.com/docs/en/memory) says, “Move instructions that matter for only part of the codebase into path-scoped rules”. Its [skills guide](https://code.claude.com/docs/en/skills) says, “full skill content only loads when invoked.” Its [best-practices guide](https://code.claude.com/docs/en/best-practices) asks for “the command it ran and its output, or the screenshot.” Keep the architecture and test discovery. Applying advice about root files indiscriminately to specialist rules risks unnecessary losses.

## 4. What I tried to break and could not

- The GitHub merge preserves the PR-state checks, failed-merge handling, user command and deletion sequence (`plugins/house/modules/github/rules/github.md:83-89`).
- The rule-shape merge preserves the pinned-figure exception and tuned constants (`plugins/house/modules/docs/rules/docs.md:29-32`).
- The budget merge preserves the no-candidate exception, narrowing review and ordered remedies (`plugins/house/modules/docs/rules/docs.md:40-49`).
- The deep-research move preserves approval before launch and extension, angle coverage and expensive-resume warnings (`plugins/house/skills/run-deep-research/SKILL.md:46-48,69-87`).

## 5. Ruling challenges

Keep Sonnet as the proposal floor. Reject using absent passes as sufficient removal evidence. Six selected details scored worse with shortened rules than without rules (`research/ablation/2026-12-15-native-load.md:113`).

Replace the literal zero-risk standard with an explicit account of remaining risk and reversibility. Keep the quality, simplicity, hook and release rulings.

One independent review suffices to identify candidates. Have a maintainer reproduce each textual finding, verify affected renders and challenge the strongest counterargument. For uncertain consequential changes, use blinded matched trials with predetermined stopping rules. Record disagreement. No removal, new gate, policy change or release should follow from my judgment alone.

## 6. What I did not read

I did not read every unchanged rule, handbook chapter, skill body, raw transcript, PR discussion or external study. I had no private adopter configurations or session logs. I did not run the checker, render fixtures, launch Claude or commission trials.

My least reliable judgments concern spontaneous skill retrieval, actual Claude behavior under competing instructions, and the frequency of specialist failures. The repository establishes textual changes and some delivery gaps. It does not establish their production incidence.