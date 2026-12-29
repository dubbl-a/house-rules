---
name: run-deep-research
description: Runs, checks, extends or resumes a `/deep-research` run through the house fork, which sets a model and an effort on every agent; use before any deep-research launch, when a run returns a `verifyNote` or unverified claims, and when the fork is missing, `STALE`, drifted or SUNSET.
background: false
---

# Run deep research

Claude Code's bundled `/deep-research` names no model and has one fan-out size. Run the house fork,
which sets a model and an effort per stage and scales to a depth, never
`Workflow({name: "deep-research"})`, unless the checker below says SUNSET.

## 1. Make sure the fork is current

Run the fork checker, `node ${CLAUDE_PLUGIN_ROOT}/scripts/check-deep-research-upstream.mjs`. Run it after
each Claude Code upgrade too. Read the verdict by name, because two of the outcomes share an exit code:

| Verdict | Exit | Do |
|---|---|---|
| unchanged | 0 | Nothing. If the installed fork is missing, run the checker with `--install`. |
| drifted | 1 | Rebuild: run it with `--install`. It still exits 1 and says `fork rebuilt at`, which is success. |
| binary not found | 1 | Find the Claude Code binary and pass `--binary=<path>`; nothing can be rebuilt before that. |
| script not found in binary | 1 | Neither the check nor `--install` can read this version (2.1.340 was one). Keep the installed fork, or build one with `--binary=<path>` pointed at an older binary, such as 2.1.337. |
| bad argument, or rebuild refused | 3 | Fix the call. If the message names an anchor that no longer matches, keep the installed fork and report it. |
| SUNSET | 2 | The bundled workflow now sets its own models: delete the fork and run the bundled one. |

The checker reads only Claude Code's bundled script, so also confirm the fork you will copy is current:
the `deep-research fork:` line of `node ${CLAUDE_PLUGIN_ROOT}/scripts/house doctor` must not say STALE,
and the fork's text must contain `confirmedMaxAgents`, the check that refuses an above-line run. If
either fails, run the command on that line's `next:` line. If the text still lacks `confirmedMaxAgents`,
stop and tell the user rather than launch.

`--install` writes the fork to `~/.claude/workflows/deep-research-tiered.js`, or under
`CLAUDE_CONFIG_DIR` when that is set. If the permission layer refuses it, give the user the command.
Leave `CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` and `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` unset: each
replaces the fork's per-stage models.

The fork's agents are the plugin's `house-rules:deep-research-stage`. A session opened before the
plugin was updated does not have that agent, so its run stops at the first one with
`not found. Available agents:`. Run `/reload-plugins` or start a new session, then launch again.

## 2. Settle the question, the depth and the verify setting

- **Question.** One topic per run. A broad question spreads the verify slots thin, so propose one run
  per topic.
- **Depth.** `light` for a lookup or a single procedure, `standard` by default, `deep` for a contested
  or multi-domain question a decision rides on. `args.budget` overrides a field the presets get wrong.
- **Verify setting.** All claims (`budget.maxVerifyClaims: 500`, which lifts the ceiling) or a stated
  cap. A cap fills with central claims first.
- **Reading every result.** Search results get fetch slots one per angle in turn, up to
  `budget.maxFetch`. Fetches that come back with no claims are replaced from the unread results in
  one extra round (`stats.slotsRefilled`). A question that needs every result read sets
  `budget.maxFetch` now, because raising it later costs about a new run.

Ask the user for the depth and the verify setting together. Give each option its agents, its total
tokens and its dollars, from `node ${CLAUDE_PLUGIN_ROOT}/scripts/house cost --workflow-estimate <agents>`,
which never changes the option you recommend. An all-claims option gives both the expected figure and
the upper bound, the fork's `at most ~N agents` figure (at `maxVerifyClaims: 500`, 228 light, 644
standard, 1034 deep). The estimate's
tokens are the mean of every past workflow agent on this account, so say it can run high for a
deep-research run. **Launch only on the answer.**

A run's agents number about 7, plus `maxFetch`, plus `fetchOverflow`, plus votes times the claims
verified; an empty fetch can add a refill fetch, and a failed lookup a retry. The upper bound counts
six angles, a full refill, a rerun of every verify vote and at most 5 claims for each of `maxFetch`
plus `fetchOverflow` sources, so a preset comes to at most 76 (light), 194 (standard) and 284 (deep). For all claims the number of claims is unknown before the run, so say
the count is an estimate and what you based it on.

**Above the line.** The line is the upper bound of a deep run at its default verify cap (284 agents).
A run whose upper bound is at or under it goes ahead on the normal ask. Any run above it, which at the
presets' fetch budgets includes an all-claims run at `standard` or `deep` and not one at `light`, and
any batch of runs proposed together whose upper bounds sum above it, never carries
"(Recommended)" and needs its own message, separate from picking an option, that states the token
total (the batch's sum) and waits for a yes. Only then launch with `confirmedMaxAgents` in the args, at
least the run's upper bound: the fork refuses an above-line run without it and says how to proceed.

## 3. Launch

Copy the installed fork into the session scratchpad and run the copy, because the Workflow tool starts
only a script the session can already read:

```
Workflow({scriptPath: <that copy>, args: {question, depth, budget, confirmedMaxAgents?}})
```

`confirmedMaxAgents` is for a confirmed above-line run only. State the depth. `args.efforts` overrides
the per-stage effort, and the comment at the top of the script lists every field. Keep the machine awake through an unattended run: an agent in flight when it
sleeps fails, and its claims return unverified.

**From an empty folder** (see Hazards), launch a headless session. Put the script copy inside the
folder, because the Workflow tool refuses one outside it. Write the request (call the Workflow tool with
that `scriptPath` and these args) to a file, and start this in the folder as a background command, since
a Bash call has its own time limit:

```bash
CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=5400000 claude -p --output-format json --strict-mcp-config --mcp-config '{"mcpServers":{}}' --allowedTools Workflow WebSearch WebFetch < <request file> > <result file>
```

Without that variable a headless session stops a workflow 10 minutes after Claude's last turn; this
allows 90. The MCP flags keep connected servers' instructions from the run's agents.

## 4. Check the result

- After a headless launch, neither exit code 0 nor `success` shows the run finished: a cut run returned
  both, and said `stopping them` on stderr. Read the run record, `<session_id>/workflows/<run id>.json`
  in the launch folder's directory under `~/.claude/projects`. The run finished when the record says
  `"status": "completed"` with the report in `result`; a cut run's says `"status": "killed"` and has no
  result. Do not judge by the run's `journal.jsonl`: a finished run can hold a few agents with a
  `started` line and no `result` line. To recover a cut run, run step 3's command in the same folder
  with `--resume <session_id>` added, asking for the same script and args plus `resumeFromRunId`.
  Finished agents are not run again.
- With all claims chosen, `unverified` is empty and `stats.claimsExtracted` equals
  `stats.claimsVerified`. On an early return with `stats.claims` above 0, `stats.claims` equals
  `stats.verified`. Zero claims has nothing to verify.
- With a cap, say how many claims were left unverified.
- When the report lacks a name, figure or date it should have, or calls a question unanswered on a
  capped run, resume the same run (`resumeFromRunId`, the same script copy) with the same args plus
  `claims: true`. The result then carries `claims.confirmed`, each with its quote and vote, and
  `claims.unchecked`, the claims outside the cap. In the same session this starts no new agent; it adds
  about 0.5 KB per claim to the context. Report an unchecked claim as unchecked, never as a finding. A
  copy of an older fork ignores the field.
- An angle with `0` in `stats.sourcesWithClaimsPerAngle` had no page that yielded a claim. Report it
  as not answered, never as a negative answer. `stats.fetchedPerAngle` counts results dealt, not
  pages read. A result without the first field comes from an older fork: for each angle in
  `stats.fetchedPerAngle`, count the `sources` with that `angle` and a `claimCount` above 0. An early
  return from an older fork names no angle on its `sources`, so report its angles as not checked.

## 5. Extend a run only with approval

A run that dropped claims returns a `verifyNote`. To extend it, pass `resumeFromRunId` with the
original args unchanged plus the note's `budget.maxVerifyClaims`. Price it first and get the user's
approval, because finished agents are reused only in some cases. An extension whose upper bound is
above the line needs the confirmation above, and `confirmedMaxAgents` in its args:

- The same session, or one resumed with `claude --resume`, reuses them. Any other session pays for
  nearly the whole run again.
- A Claude Code older than 2.1.305 also runs nearly everything again, and so does one older than
  2.1.318 when the run stopped on a usage limit.
- Raising `budget.maxFetch` reruns every verify agent, and each fetch from the first added one on.
  Price it as a new run.

## Hazards

- **Launching without asking.** A run costs real money, and the verify setting decides how much of the
  report was checked. An ask that shows no tokens, hides an all-claims upper bound, or prices each run
  of a batch alone lets a user approve what they have not seen.
- **Taking the question for all the agents see.** Each also gets the launching folder's path and, in a
  git repo, the git user name, the branch, the changed file names and recent commit subjects. From its
  second request on it holds the instructions of the session's connected servers, which name the
  connected accounts. It gets no instruction file and no memory index. A real run's agents held chat
  messages, though a test name in chat reached none. These agents write the web searches, so a name
  left out of the question can still reach one. When a question has to stay private or neutral, say so
  before launch, launch from an empty folder (step 3), search the agents' queries for the names after,
  and never promise that a name stays out.
