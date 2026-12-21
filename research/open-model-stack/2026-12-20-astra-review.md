<!-- docs-drift-ignore-file: a dated record; a second vendor model reply kept verbatim -->
# GPT-6.3-Astra review of the open-model trial plan (v2), 2026-12-20

Verbatim reply, except finding 5: its dollar amounts, which were derived from the owner's usage, are replaced with multiples of U (30 days of usage at Anthropic list prices), as in `2026-12-20.md`. The plan it reviewed and what was done with each finding are in that file.

## VERDICT: REWORK

The trial could reject the best affordable harness, accept a stack that cannot enforce the branch guard, and draw a cost conclusion from incorrect prices and insufficient usage data.

## FINDINGS

### 1. MUST-FIX — Steps 0–2, 4, 6. The isolation boundary is insufficient.

Together guarantees US inference processing only. Its guarantee excludes routing, logging and storage. Its [terms](https://www.together.ai/terms-of-service) do protect content under ZDR. The [Claude Code control](https://code.claude.com/docs/en/data-usage) introduces another problem. Consumer subscriptions can permit training, and [Anthropic API inference](https://platform.claude.com/docs/en/manage-claude/data-residency) defaults to global routing.

A separate Mac account still lets executed code read accessible credentials and make outbound connections. Kimi's [headless mode](https://www.kimi.com/code/docs/kimi-code-cli/reference/kimi-command.html) automatically decides permissions.

**Counterargument:** The isolated account substantially reduces the damage from a compromised agent. Together's [geographic guarantee](https://docs.together.ai/docs/serverless/geo-specific-inference.md) may satisfy an inference-only interpretation.

**Fix:** Start with public tasks. Before private tasks, establish acceptable residency for every arm, including the control. Use a disposable sandbox with restricted egress and an external credential-injecting proxy. Disable unapproved integrations and inspect repository configuration. Apply the same requirements to any subsequent [gateway and fallback routes](https://vercel.com/docs/ai-gateway/models-and-providers/provider-options).

### 2. MUST-FIX — E9, E11, Step 6. Blocking hooks do not establish fail-closed enforcement.

[Codex hooks](https://learn.chatgpt.com/docs/hooks) can block calls. `PreToolUse`, matching `Bash` for shell and unified execution, accepts exit 2 with a stderr reason, or:

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Protected branch"}}
```

Errors, malformed output and timeouts can let execution continue. Changed or untrusted hooks are skipped. [Kimi explicitly documents fail-open behavior](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/customization/hooks.md) too. The installed Codex 0.179.0 has hooks enabled.

**Counterargument:** The existing plugin may already handle ordinary denials correctly.

**Fix:** Test denial, missing executable, crash, timeout and alternate execution paths before selection. Enforce protected-branch restrictions independently of hooks, or explicitly accept losing that guarantee.

### 3. MUST-FIX — E3, Steps 4–5. Flash is tested in only one harness, and the comparison-board claim is false.

The independent [Harness Leaderboard](https://harness-hub-harness-leaderboard.hf.space/?__theme=system&effort=high&model=deepseek-v4.1-flash&weight=0&x=cost&y=macro) runs the same open models across both Kimi Code and OpenCode. Its December 20 high-effort Flash results include:

| Harness | Score |
|---|---:|
| Oppi | 73.9% |
| DeepSeek Harness | 71.5% |
| OpenHands SDK | 71.4% |
| Codex | 70.5% |
| OpenCode | 69.6% |
| Kimi Code | 68.9% |
| Mini-SWE-agent | 68.5% |
| Pi / Cline | 68.4% |

The [method and changelog](https://huggingface.co/spaces/harness-hub/harness-leaderboard/blob/main/CHANGELOG.md) disclose that Oppi was developed against these tasks and OpenHands required reasoning configuration.

**Counterargument:** These are different benchmarks, with no verified 1214 match. OpenHands SDK results do not establish CLI parity.

**Fix:** Add DeepSeek Harness × Flash 1214. It is MIT, supports [custom Chat Completions providers](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/providers.md), [subagent model overrides](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/subagent/subagent/README.md) and [permission gates](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cookbook/extension-cookbook.md). Disable its [telemetry](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/base/cordis.patch.yml). Prioritize OpenHands next. The evidence doesn't justify adding every other CLI.

### 4. MUST-FIX — E11, Steps 2–4. Codex is viable conditionally, with incomplete configuration.

[Responses support](https://docs.together.ai/docs/inference/responses-api.md) explicitly covers K3.1 Pro and Flash **1017**. Together warns that unlisted models can produce malformed output. Flash 1214 is absent. Stored conversations, hosted tools and `/responses/compact` are unsupported.

Use the following in the isolated user's `$CODEX_HOME/config.toml`, following the [provider configuration](https://learn.chatgpt.com/docs/config-file/config-advanced) and [reference](https://learn.chatgpt.com/docs/config-file/config-reference).

```toml
model = "moonshotai/Kimi-K3.1-Pro"
model_provider = "together"
web_search = "disabled"
sandbox_mode = "workspace-write"

[model_providers.together]
name = "Together US"
base_url = "https://us-api.together.ai/v1"
env_key = "TOGETHER_API_KEY"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
```

Responses is the default and only wire protocol. Supply the named credential securely to the client. Project-local provider definitions are ignored.

**Counterargument:** The proposed D arm uses supported Kimi. Together even publishes a [Codex launcher](https://docs.together.ai/docs/togetherlink.md), although its automatic routing is unsuitable here.

**Fix:** Keep D. Test streamed tool calls, history replay and compaction. For snapshots without `.git`, [Codex exec requires](https://learn.chatgpt.com/docs/non-interactive-mode) `--skip-git-repo-check` or a fresh local repository.

### 5. MUST-FIX — E5 and cost expectation. Wrong Flash prices and unsupported estimates.

[Together’s model table](https://docs.together.ai/docs/serverless/models.md) explicitly prices 1214, including US caching.

| Per million tokens | Input | Cached | Output |
|---|---:|---:|---:|
| Flash 1214 | $0.24 | $0.0048 | $0.96 |
| Flash 1214 US | $0.30 | $0.006 | $1.20 |

Using [Anthropic prices](https://platform.claude.com/docs/en/about-claude/pricing), unchanged token counts and E5's three categories:

- Kimi's uncached-input/output equivalent is 30% × ¼ + 40% × ½ + 30% = **0.575 U**, or **0.72 U US**.
- The all-cache-read equivalent is **1.30 U**, or **1.62 U US**.
- Including five-minute cache writes at Anthropic's 1.25× rate makes an illustrative minimum 0.46 U / 0.575 U possible. One-hour writes change it again.
- Assuming every category splits proportionally 56/44, corrected US mixed-model equivalents span approximately **0.43 U–0.93 U** across those three categories.
- The 2.3× and 4.3× cache penalties implicitly assume an initial 85% hit rate.

**Counterargument:** The advertised ranges are plausible scenarios. E3's sevenfold task-cost difference checks out.

**Fix:** Reprice actual monthly input, cache-write, cache-read and output counts separately by model and parent/subagent. Neither “likely” range follows from the supplied totals. Measure task-volume and token inflation before extrapolating.

### 6. MUST-FIX — Steps 3–5. The grader can reward doing nothing.

Passing the completed commit proves solvability. It doesn't establish that the starting snapshot fails. [SWE-bench](https://www.swebench.com/original) explicitly checks failing-before/passing-after tests. [Anthropic](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) also recommends clean trial environments and unambiguous grading.

**Counterargument:** Five tasks can expose decisive failures cheaply.

**Fix:** Require a failing baseline, passing reference and hidden immutable tests. Reset files, sessions and memory between attempts. Define success beforehand, e.g. two of three unaided passes per task, with a separate three-of-three reliability measure. Retry transient [429/503 failures](https://docs.together.ai/docs/serverless/rate-limits.md) before eliminating an arm.

### 7. MUST-FIX — Steps 2–5. The trial omits the workflow consuming 44% of current usage.

No arm requires cheaper delegated agents. Copying global instructions also misses scoped [Claude rules](https://code.claude.com/docs/en/memory). Kimi's [secondary-model pool](https://www.kimi.com/code/docs/kimi-code-cli/configuration/config-files.html) supports multiple choices, although [agent-file model fields](https://www.kimi.com/code/docs/kimi-code-cli/customization/agents.html) are ignored.

**Counterargument:** A single-agent fallback may still be useful.

**Fix:** Include one representative orchestration task with named workers, verified model routing, equivalent scoped rules, MCP and unattended approvals. Record dropped capabilities explicitly. Pin reasoning effort and inspect [reasoning replay](https://docs.together.ai/docs/inference/chat/reasoning.md) at the provider boundary.

### 8. SUGGESTION — E9–E13, Step 6. Several supposedly missing features exist.

[OpenCode](https://opencode.ai/docs/build/plugins/migrate-v1/) documents blocking pre-execution hooks, [session cost statistics](https://opencode.ai/docs/build/api) and [scheduled automation](https://opencode.ai/changelog?area=core%2Cterminal%2Csdk). Its [permissions](https://opencode.ai/docs/permissions/) include `.env` exceptions. Codex documents [persistent memory](https://learn.chatgpt.com/docs/customization/memories) and [automatic approval review](https://learn.chatgpt.com/docs/sandboxing/auto-review). Kimi documents [remote environments](https://www.kimi.com/code/docs/kimi-code-cli/guides/remote-environment.html) and configurable web services without mandatory OAuth.

**Counterargument:** Local scheduling and remote execution don't guarantee hosted scheduling or provider-compatible classification.

**Fix:** Test existing features before budgeting replacements. Follow Together’s [cache guidance](https://docs.together.ai/docs/inference/chat/prompt-caching.md) on stable prefixes, tool ordering and `prompt_cache_key`.

### 9. SUGGESTION — E2, E7, E8. Three qualifications matter.

The [licence](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/main/LICENSE) uses aggregate affiliate revenue for MaaS operators and includes a separate monthly-revenue attribution trigger. [Prepaid metering](https://docs.together.ai/docs/billing-spend-controls.md) can overshoot zero. [Together pricing](https://www.together.ai/pricing) implies $91.92/hour for eight B300s and $148.64 for sixteen B200s on demand.

**Counterargument:** None overturns the internal-use or rental decision.

**Fix:** Correct the thresholds, reserve spending headroom and identify the GPU vendor behind each quote.

## CHECKED AND HOLDS

- E1's reported [Vals scores](https://www.vals.ai/benchmarks/terminal-bench-4-1) and E3's [Artificial Analysis figures](https://artificialanalysis.ai/agents/coding-agents/comparisons/deepseek-harness-vs-kimi-code-cli).
- E4's [six-point finding](https://www.anthropic.com/research/infrastructure-noise), E8's [hardware configurations](https://recipes.vllm.ai/moonshotai/Kimi-K3.1-Pro), E12's evaluation guidance.
- Both [US model IDs and endpoint](https://docs.together.ai/docs/serverless/geo-specific-inference.md), Kimi pricing and automatic best-effort caching.

## COULD NOT CHECK

Live US Responses interoperability, actual cache-hit rates, new-account throughput, private transcript arithmetic, telemetry payloads and the developer's existing hook implementation. No paid requests or file changes were made.