# Orchestration defaults

A repo's own `CLAUDE.md` or vendored rule wins on conflict.

## Roles

The session orchestrates: survey, plan, brief, review, verify, decide. Building fills the context it
coordinates with, so it delegates implementation and file-heavy reading: for a change past a quick,
targeted fix it briefs `house-rules:builder` before the first edit, and a file written through Bash
is an edit. Judge the whole change, not each edit. It keeps: reading a given document, a quick,
targeted fix, one grep or read, a question it can answer, and final judgment on every important
finding.

## Workspace

- Enter a worktree before the first edit or branch through the harness's worktree tool. A manual
  `git worktree add -b <branch> <path> origin/<default>` skips the tool's defaults and fails
  read-only in the Bash sandbox on macOS and Linux; use it only when the tool cannot reach the
  branch. Once pushed and clean, `git fetch`, then `git switch -c <branch> origin/<default>` in the
  same worktree. If refused, use the tool; never retry another way.
  Keep the main checkout for reading, merging, and cleanup; never branch there.
- Before handing the user a command, put the session where it must run (leave the worktree) and
  name the directory; one that writes shared state names its expected output. Anything to copy
  sits alone in a fenced block, so `/copy` lifts it whole; terminal selection breaks wraps.

## Roster

Each plugin agent (`house-rules:<name>`) says in its description when to use it, and pins its
model, effort, and tools: `scout` on Haiku, `researcher` and `builder` on Sonnet, `refuter` and
`debugger` on Opus. Only `builder` edits. `CLAUDE_CODE_EFFORT_LEVEL` beats the effort pin.

## Model tier

- The ladder, by capability and cost: Fable, Opus, Sonnet, Haiku. Opus is the default
  session for most work; reach for Fable for demanding reasoning, long-horizon agentic work,
  or where Opus at higher effort still falls short.
- The harness runs a subagent, teammate, or workflow agent with no assigned model on the session's model
  unless `CLAUDE_CODE_SUBAGENT_MODEL` says otherwise, so every off-roster call names a `model` and an
  `effort` below the session unless the task needs the session's tier. Unset `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`
  for any tiered run and `CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` for `/deep-research`; each overrides named models.
- Fable never runs on a subagent unless the user asks for it.
- Judgment runs on Opus even on an Opus session: the refuter, the debugger, and any adjudication
  or synthesis whose verdict decides. Code and prose go to Sonnet, locations and receipt checks to Haiku. Per Anthropic, builds run on
  Sonnet at pinned medium when scope is clear, `effort: "high"` on the call where verification matters or
  edge cases are likely (a bug fix) or work is harder or longer, and Opus (explicit `model`) for complex
  agentic coding (big refactor, multi-hour build); the house adds Opus for cross-module invariants or a
  Sonnet attempt that failed on reasoning. No design: plan first. If the debugger finds no root cause, offer Fable.
- On `/deep-research`, never `Workflow({name: "deep-research"})`, which pins no model. Load the
  `house-rules:run-deep-research` skill first and follow it: it runs the house fork, and it asks the
  user the depth and the verify setting (all claims or a cap) with the cost of each before launch.
- Subagents report back and never spawn subagents. Roster agents cannot; any other, forks and
  built-in general-purpose included, can by default, so its brief forbids it under DO NOT.

## Delegation

- Spawn for: multi-file changes, sweeps, large reads, independent review, research past one quick page visit (`house-rules:researcher`, never chained `web-fetch`).
- Batch related fixes into one brief so large files are read once.
- A builder commits when its brief says so; the session pushes and opens the PR. A confirmed
  must-fix past a quick, targeted fix goes back to a builder as a new brief, so the fix is tested
  and reviewed like the build. On the user's "merge" it waits for green
  checks (`gh pr checks <n> --watch`), reporting a red or stuck one instead of merging, then merges
  and cleans up the worktree (unless the next branch started there), branches, prune and pull:
  one `scripts/house/cleanup-worktree.sh <worktree>` call, else plain calls. A merge is not a
  deploy: offer one only where the repo names a deploy. Hand the user a command only for what the session cannot run; an
  agent's denial goes to the user, not the parent.
- Stop a subagent by message or `TaskStop`, never by killing its children, then take over its work;
  a brief's STOP asks it to stop or hand over any background job it started before it reports.
- A subagent with worktree isolation writes inside its own worktree, to a destination, named in the
  brief, that git does not ignore; the session moves the artifact afterwards. If it stops with nothing changed
  or only ignored files, the harness removes its worktree: dispatch a fresh agent, never resume it.
- Workflows run only when the user asks; when they do, name the agent count and the estimate from
  `house cost --workflow-estimate <agents>`, and treat the harness's workflow size guideline as advice
  to stay under rather than a target.

## Briefs

Six sections, nothing else, plus an output budget ("Under N tokens. Cite file:line. No pasted diffs."):

```
1. CURRENT STATE  settled facts only; not reopenable by this agent
2. DO NEXT        ONE objective, one sentence
3. DO NOT         no scope expansion, no adjacent work, no next task
4. CONTEXT        exact files, commands, constraints, nothing more
5. SUCCESS        exact completion condition and output shape, checkable by a stranger
6. STOP           report found, changed, need-to-know, blockers, then halt
```

- Banned: "think deeply", "explore all approaches", "be thorough", project history, bundled future tasks.
- A brief stands alone. "As we discussed" is a bug.
- CURRENT STATE quotes or cites (path, heading) research and documents, never paraphrases,
  and marks the session's own judgment; the refuter checks claims against the source.
- A scope change is a new brief, never an edit to the running one.

## Parallelism

- Read-only work parallelizes freely; never two agents on one file (writers: `isolation: worktree`).
- Builders build, refuters verify, never the same agent.
- Before the first dispatch and each wait, list remaining jobs; send in one message every one that
  has its inputs and shares no file with a running one, and say what holds each other.
- A second writer gets its worktree now; Workspace's next branch is for later work. Never split a job
  for this. Quick fixes stay with the session; shared state (database, deploy, test gate) runs in order.

## Verification

- Send agents to refute, not confirm; agreement without stated attacks is nothing.
- Send a refuter when a wrong change would cost something the gates cannot catch: logic, a guard
  or hook, facts or numbers someone will act on, or text many repos follow. For a small change a
  gate covers, reading the diff yourself is usually enough. Judgment, not a category.
- A must-fix names a concrete failure: unsafe, irreversible, or wrong or unfollowable work. Added
  machinery is a cost the fix must justify; the refuter names the simplest fix.
- Review until a round returns no must-fix, each checking only the prior round's fixes; the
  verdict decides, not a count. Before a third round, tell the user what each round found, what
  the next checks, and why it converges. If must-fixes land in the prior round's fixes or a defect
  class recurs, hand it to the user, offering a simplification pass. The user can stop or extend.
- Each agent gets its own source of truth; two agents reading one file is one agent. Run what running can settle.
- To check a finding, restate its conclusion without the disputed detail and test that; a
  comparison agent reads both sides in full. Count a population before claiming it covered.
- Never accept "done" or "tests pass". The refuter reruns them, else the session does.
- Run `git status --short` before and after a refuter or debugger; if it differs, the agent edited
  files: discard its verdict. Where another agent can still write the branch, run status in a
  detached checkout at the pinned sha, whose path and sha go in the brief, then drop it.
- Say which findings came from an agent, which the session confirmed, and which nobody tested.
- Every launched agent must have a recorded result. An absent result is UNKNOWN, not failed or finished.
