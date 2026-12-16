---
name: run-deep-research
description: Runs, checks, extends or resumes a `/deep-research` run through the house fork, which sets a model and an effort on every agent; use before any deep-research launch, when a run returns a `verifyNote` or unverified claims, and when the fork is missing, `STALE`, drifted or SUNSET.
background: false
---

# Run deep research

Claude Code's bundled `/deep-research` names no model, so every agent runs on the session's model, and
its fan-out is the same size whatever is asked. The house fork sets a model and an effort per stage
and scales to a depth. Run the fork, never `Workflow({name: "deep-research"})`, unless the checker
below says SUNSET.

## 1. Make sure the fork is current

Run the fork checker, `scripts/house/check-deep-research-upstream.mjs` in a repo that vendors it, else
`${CLAUDE_PLUGIN_ROOT}/modules/claude-code/files/check-deep-research-upstream.mjs`. Run it after each
Claude Code upgrade too. Read the verdict by name, because two of the outcomes share an exit code:

| Verdict | Exit | Do |
|---|---|---|
| unchanged | 0 | Nothing. If the installed fork is missing, run the checker with `--install`. |
| drifted | 1 | Rebuild: run it with `--install`. It still exits 1 and says `fork rebuilt at`, which is success. |
| binary not found | 1 | Find the Claude Code binary and pass `--binary=<path>`; nothing can be rebuilt before that. |
| script not found in binary | 1 | Neither the check nor `--install` can read this version (2.1.340 was one). Keep the installed fork, or build one with `--binary=<path>` pointed at an older binary, such as 2.1.337. |
| bad argument, or rebuild refused | 3 | Fix the call. If the message names an anchor that no longer matches, keep the installed fork and report it. |
| SUNSET | 2 | The bundled workflow now sets its own models: delete the fork and run the bundled one. |

`--install` writes the fork to `~/.claude/workflows/deep-research-tiered.js`, or under
`CLAUDE_CONFIG_DIR` when that is set. If the permission layer refuses it, give the user the command.
Leave `CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` and `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` unset: each
replaces the fork's per-stage models.

## 2. Settle the question, the depth and the verify setting

- **Question.** One topic per run. A broad question spreads the verify slots thin, so propose one run
  per topic.
- **Depth.** `light` for a lookup or a single procedure, `standard` by default, `deep` for a contested
  or multi-domain question a decision rides on. `args.budget` overrides a field the presets get wrong.
- **Verify setting.** All claims (`budget.maxVerifyClaims: 500`, which lifts the ceiling) or a stated
  cap. A cap fills with central claims first.
- **Reading every result.** Search results get fetch slots one per angle in turn, up to
  `budget.maxFetch`. A question that needs every result read sets it now, because raising it later
  costs about a new run.

Ask the user for the depth and the verify setting together. Give each option its agent count and the
estimate from `node ${CLAUDE_PLUGIN_ROOT}/scripts/house cost --workflow-estimate <agents>`, which never
changes the option you recommend. **Launch only on the answer.**

A run's agents number about 7, plus `maxFetch`, plus `fetchOverflow`, plus votes times the claims
verified, and a failed lookup can add a retry. The presets come to at most about 41 (light), 102
(standard) and 160 (deep). For all claims the number of claims is unknown before the run, so say the
count is an estimate and what you based it on.

## 3. Launch

Copy the installed fork into the session scratchpad and run the copy, because the Workflow tool starts
only a script the session can already read:

```
Workflow({scriptPath: <that copy>, args: {question, depth, budget}})
```

State the depth. `args.efforts` overrides the per-stage effort. Keep the machine awake through an
unattended run: an agent in flight when it sleeps fails, and its claims return unverified.

## 4. Check the result

- With all claims chosen, `unverified` is empty and `stats.claimsExtracted` equals
  `stats.claimsVerified`. On an early return with `stats.claims` above 0, `stats.claims` equals
  `stats.verified`. Zero claims has nothing to verify.
- With a cap, say how many claims were left unverified.
- An angle with `0` in `stats.fetchedPerAngle` had no source read. Report it as not answered, never as
  a negative answer.

## 5. Extend a run only with approval

A run that dropped claims returns a `verifyNote`. To extend it, pass `resumeFromRunId` with the
original args unchanged plus the note's `budget.maxVerifyClaims`. Price it first and get the user's
approval, because finished agents are reused only in some cases:

- The same session, or one resumed with `claude --resume`, reuses them. Any other session pays for
  nearly the whole run again.
- A Claude Code older than 2.1.305 also runs nearly everything again, and so does one older than
  2.1.318 when the run stopped on a usage limit.
- Raising `budget.maxFetch` reruns every verify agent, and each fetch from the first added one on.
  Price it as a new run.

## Hazards

- **Launching without asking.** A run costs real money, and the verify setting decides how much of the
  report was checked.
- **Trusting a capped report as fully checked.** One run verified 8 of 42 claims and read as finished.
- **Running the bundled name.** It looks the same and puts every agent on the session's model.

An edit to this skill reaches a repo with the next plugin release, and a session started after it.
