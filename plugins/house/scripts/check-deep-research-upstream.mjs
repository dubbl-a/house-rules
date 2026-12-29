#!/usr/bin/env node
// check-deep-research-upstream.mjs: watch Claude Code's bundled `deep-research`
// workflow for the change that retires house's per-stage model pins, and
// rebuild the pinned copy from the installed binary when asked.
//
// Why this exists (rule "Set the model explicitly on every subagent and
// workflow agent", claude-code module): the bundled workflow names no model
// on any agent() call and takes only a question string as args, so every one
// of its ~100 agents inherits the session model. Until the native workflow
// takes a model, the fix is a fork of its script with `model:` on each call.
// The fork also replaces the native's fixed fan-out (3 votes x 25 claims, a
// fetch cap that high-relevance results bypass) with a depth preset the
// caller picks per question: args.depth "light" | "standard" | "deep", any
// field overridable via args.budget. It also stops verifiers refuting a
// faithfully quoted claim for a weak source: they label it weak-source
// instead, the tally keeps it, and the run reports the split (issue #295). It
// refuses a run above a capped deep run (at the presets' fetch budgets, an
// all-claims run at standard or deep) unless args carry confirmedMaxAgents, so
// a user sees the size before it starts (#873).
// This tool keeps that fork honest without
// vendoring Anthropic's script text into a repo: it reads the script out of
// the locally installed binary.
//
// Usage:
//   node plugins/house/scripts/check-deep-research-upstream.mjs [--binary=<path>] [--baseline=<sha256>] [--json]
//   node plugins/house/scripts/check-deep-research-upstream.mjs --rebuild=<out.js> [--force] [--binary=<path>]
//   node plugins/house/scripts/check-deep-research-upstream.mjs --install[=<path>] [--binary=<path>]
//
// --install rebuilds the fork to <CLAUDE_CONFIG_DIR or ~/.claude>/workflows/deep-research-tiered.js
// (or <path>), overwriting any existing file and creating parent dirs. It is
// mutually exclusive with --rebuild, and a SUNSET (exit 2) never installs.
// Exit codes (the three-way contract a caller must read, never "non-zero = bad"):
//   0  native script unchanged since the recorded baseline; keep the fork
//   1  native script drifted, or no binary/no bundled script was found; re-derive the fork with --rebuild
//   2  SUNSET: the native workflow now sets per-agent models or reads a per-stage model map; delete the fork
//   3  bad argument, or a --rebuild failure (an anchor the pins rely on no longer matches exactly once)
//
// The binary locator assumes a POSIX shell and an XDG-style install layout
// (`sh -c 'command -v claude'`, `~/.local/share/claude/versions/`), so it does
// not resolve an install on Windows. An npm-global install names its binary
// with no version in the filename, so versionOf() reports it as "unknown"
// rather than guessing wrong.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, realpathSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Baseline: sha256 of the unescaped native script body (from `// deep-research:`
// through the closing brace of its final return) as shipped in the version named.
// Update both fields together when re-deriving the fork after a drift report.
// The hash is of the UTF-16LE copy 2.1.341 ships (#663); a UTF-8 copy holds
// the source's \uXXXX escapes and hashes differently for the same workflow.
export const BASELINE = {
  version: '2.1.341',
  sha256: 'f5343caad292ccd02aeec764326e5ee07daca8f0e35231e1cb2fa98b30ac6b40',
};

const BODY_START = '// deep-research:';
const BODY_END_ANCHOR = 'agentCalls:';

// The five agent() option objects the fork adds a model, an effort and the
// stage agent type to. Each must match exactly once in the native body or the
// rebuild refuses, so a silently mismatched pin can never ship.
export const PINS = [
  ['{ label: "scope", schema: SCOPE_SCHEMA }', '{ label: "scope", schema: SCOPE_SCHEMA, model: MODELS.scope, effort: EFFORTS.scope, agentType: AGENT_TYPE }'],
  ['phase: "Search", schema: SEARCH_SCHEMA\n', 'phase: "Search", schema: SEARCH_SCHEMA, model: MODELS.search, effort: EFFORTS.search, agentType: AGENT_TYPE\n'],
  ['schema: EXTRACT_SCHEMA,\n', 'schema: EXTRACT_SCHEMA,\n          model: MODELS.fetch,\n          effort: EFFORTS.fetch,\n          agentType: AGENT_TYPE,\n'],
  ['schema: VERDICT_SCHEMA,\n', 'schema: VERDICT_SCHEMA,\n          model: MODELS.verify,\n          effort: EFFORTS.verify,\n          agentType: AGENT_TYPE,\n'],
  ['{ label: "synthesize", schema: REPORT_SCHEMA }', '{ label: "synthesize", schema: REPORT_SCHEMA, model: MODELS.synthesize, effort: EFFORTS.synthesize, agentType: AGENT_TYPE }'],
];
// The scope and synthesize prompts, which agent() cannot stop from using
// tools: the scope agent ran 15 web searches itself and never returned angles
// (issue #230). Each sentence goes before the prompt's final "Structured
// output only." and the anchor runs on to the agent's label so it matches
// exactly once (other prompts end the same way). `\n` here is the literal
// backslash-n of the JS source.
export const PROMPT_PINS = [
  ['Avoid redundancy.\\n\\nStructured output only.",\n  { label: "scope"', 'Avoid redundancy.\\n\\nDo not call any tool (no ToolSearch, WebSearch or WebFetch): write the angles from the question text alone. The Search phase runs every query you return.\\n\\nStructured output only.",\n  { label: "scope"'],
  ['weren\'t answered.\\n\\nStructured output only.",\n  { label: "synthesize"', 'weren\'t answered.\\n\\nWork only from the claims above. Do not call any tool (no ToolSearch, WebSearch or WebFetch).\\n\\nStructured output only.",\n  { label: "synthesize"'],
];
// The four fan-out constants the fork replaces with a depth-scaled budget.
// Native fixes them, so every non-trivial question costs the same ~110
// agents: 3 votes x 25 claims is 75 verifiers whatever the question, and the
// fetch cap only binds medium/low relevance, so high-relevance hits overshoot
// it (28 fetched against a cap of 15 on 2026-09-18). The block must match
// exactly once or the rebuild refuses, like the model pins.
export const BUDGET_LINE = 'const VOTES_PER_CLAIM = 3\nconst REFUTATIONS_REQUIRED = 2\nconst MAX_FETCH = 15\nconst MAX_VERIFY_CLAIMS = 25\n';
const BUDGET_REPLACEMENT = `// args: a question string, or {question, depth: "light" | "standard" | "deep",
// models: {scope, search, fetch, verify, synthesize},
// efforts: {scope, search, fetch, verify, synthesize},
// budget: {maxFetch, fetchOverflow, maxVerifyClaims, minPerAngle, maxVerifyCeiling, votes, refutationsRequired},
// confirmedMaxAgents,
// claims: true to also return the claims behind the report, as {confirmed, unchecked}}.
// Every field but question is optional.
const ARGS_OBJ = (args && typeof args === "object" && !Array.isArray(args)) ? args : {}
// Depth presets scale the fan-out to the question. Agents ~= 1 + angles +
// fetched + votes * verified + 1: light ~35, standard ~70, deep ~130 at
// maxVerifyClaims, more when the per-angle floor lifts the verify cap to
// maxVerifyCeiling (native is ~110 on every question), and at most ~76,
// ~194, ~284 counting six angles, a full refill of empty fetches and a rerun
// of every verify vote (see upperBoundAgents). The verify cap is
// min(maxVerifyCeiling, max(maxVerifyClaims, minPerAngle * angles that
// produced claims)). Pick via args.depth; override any field via args.budget;
// an explicit maxVerifyClaims also lifts the ceiling to match. fetchOverflow
// is how far past maxFetch a high-relevance result may still be fetched;
// native lets it run unbounded.
const DEPTH_PRESETS = {
  light: { maxFetch: 8, fetchOverflow: 2, maxVerifyClaims: 8, minPerAngle: 2, maxVerifyCeiling: 12, votes: 2, refutationsRequired: 2 },
  standard: { maxFetch: 15, fetchOverflow: 5, maxVerifyClaims: 15, minPerAngle: 3, maxVerifyCeiling: 25, votes: 3, refutationsRequired: 2 },
  deep: { maxFetch: 25, fetchOverflow: 8, maxVerifyClaims: 30, minPerAngle: 4, maxVerifyCeiling: 40, votes: 3, refutationsRequired: 2 },
}
const DEPTH = Object.prototype.hasOwnProperty.call(DEPTH_PRESETS, ARGS_OBJ.depth) ? ARGS_OBJ.depth : "standard"
const BUDGET = Object.assign({}, DEPTH_PRESETS[DEPTH], ARGS_OBJ.budget || {})
for (const k of Object.keys(DEPTH_PRESETS.standard)) {
  if (!Number.isInteger(BUDGET[k]) || BUDGET[k] < 0) return { error: "args.budget." + k + " must be a non-negative integer, got " + JSON.stringify(BUDGET[k]) }
}
if (BUDGET.votes < 1 || BUDGET.refutationsRequired < 1 || BUDGET.refutationsRequired > BUDGET.votes) {
  return { error: "args.budget: need 1 <= refutationsRequired <= votes, got votes=" + BUDGET.votes + " refutationsRequired=" + BUDGET.refutationsRequired }
}
if (ARGS_OBJ.claims !== undefined && typeof ARGS_OBJ.claims !== "boolean") return { error: "args.claims must be true or false, got " + JSON.stringify(ARGS_OBJ.claims) }
// An explicit maxVerifyClaims is a request, so it lifts the ceiling rather
// than being clamped by it.
if (ARGS_OBJ.budget && Object.prototype.hasOwnProperty.call(ARGS_OBJ.budget, "maxVerifyClaims")) {
  BUDGET.maxVerifyCeiling = Math.max(BUDGET.maxVerifyCeiling, BUDGET.maxVerifyClaims)
}
const VOTES_PER_CLAIM = BUDGET.votes
const REFUTATIONS_REQUIRED = BUDGET.refutationsRequired
const MAX_FETCH = BUDGET.maxFetch
const MAX_VERIFY_CLAIMS = BUDGET.maxVerifyClaims
// The most agent() calls one run can make, from every agent( site in this
// script: 1 scope; at most 6 search agents (the scope schema's maxItems, not
// the 5 the prompt asks for); at most maxFetch + fetchOverflow fetch agents,
// plus one refill round of at most as many again, stopping the total at
// the 36 results six searches return (the search schema's maxItems, six) unless
// the first round alone is allowed more;
// at most maxVerifyCeiling claims verified, and no more than the run can
// extract, which is 5 (the extract schema's maxItems) from each of maxFetch +
// fetchOverflow sources, since a refill fetch only replaces one that gave none;
// each claim by votes agents, and each of those votes rerun once when it made
// no web lookup (the retry pass), so twice that; 1 synthesis. A harness-level retry of a failed agent is not
// counted. A real run is usually far below it, because the claim count is
// unknown until the run.
const mostFetches = (first) => Math.max(first, Math.min(2 * first, 6 * 6))
const mostClaims = (b) => Math.min(b.maxVerifyCeiling, 5 * (b.maxFetch + b.fetchOverflow))
const upperBoundAgents = (b) => 1 + 6 + mostFetches(b.maxFetch + b.fetchOverflow) + 2 * mostClaims(b) * b.votes + 1
const UPPER_BOUND_AGENTS = upperBoundAgents(BUDGET)
log("Depth: " + DEPTH + " (fetch<=" + (MAX_FETCH + BUDGET.fetchOverflow) + " plus a refill of empty ones, verify " + MAX_VERIFY_CLAIMS + " claims or " + BUDGET.minPerAngle + " per angle, ceiling " + BUDGET.maxVerifyCeiling + ", x " + VOTES_PER_CLAIM + " votes; at most ~" + UPPER_BOUND_AGENTS + " agents)")
// Per issue #873: a run whose upper bound is above a deep run at its default
// verify cap, which at the presets' fetch budgets an all-claims run is at
// standard and deep and not at light, needs the caller to pass the user's
// explicit confirmation as args.confirmedMaxAgents, a number at least the
// run's upper bound. The line is the deep preset's own upper bound, so it
// moves when the presets do. This check sees one run: a batch of runs proposed
// together is totalled against the same line by the skill, not here. The
// refusal returns before any agent starts. Below the line the field is ignored.
const CONFIRM_LINE_AGENTS = upperBoundAgents(DEPTH_PRESETS.deep)
if (UPPER_BOUND_AGENTS > CONFIRM_LINE_AGENTS && !(Number.isInteger(ARGS_OBJ.confirmedMaxAgents) && ARGS_OBJ.confirmedMaxAgents >= UPPER_BOUND_AGENTS)) {
  return { error: "Refused before any agent was started: this run is at most ~" + UPPER_BOUND_AGENTS + " agents. The script cannot know the claim count before the run, so that is the most it can spend and the usual figure is lower. It is above the ~" + CONFIRM_LINE_AGENTS + " agents of a deep run at its default verify cap, so it needs the user's explicit confirmation. To proceed: price it with house cost --workflow-estimate " + UPPER_BOUND_AGENTS + ", tell the user the token total beside the agent count and dollars, get their explicit yes that names that token total, then rerun with args.confirmedMaxAgents set to at least " + UPPER_BOUND_AGENTS + ". Or bring the run under the line with a verify cap (budget.maxVerifyClaims) or a lower depth, and no confirmation is needed." }
}
`;
// The fetch budget's bypass: native lets any high-relevance result through
// once the slots are spent, so the cap is soft. The fork bounds the overshoot.
export const FETCH_BYPASS_LINE = '      if (fetchSlots <= 0 && relRank[r.relevance] >= 1) {\n';
const FETCH_BYPASS_REPLACEMENT = '      if (fetchSlots <= 0 && (relRank[r.relevance] >= 1 || fetchSlots <= -BUDGET.fetchOverflow)) {\n';

// The verify selection: native sorts every claim globally by importance and
// source quality and verifies the top N, so a couple of angles with strong
// sources can take every slot and the rest go unverified (issue #139: all 15
// standard slots went to two angles). The fork keeps that sort as the order
// within each angle, with one key added (#1010): a claim's position among its
// page's claims of the same importance, so equally ranked claims take one per
// page before a second and one page cannot use up its angle's checks. A capped run verifies the claims the answer rests on
// first (#355): the slots fill tier by tier in importance order (every
// central claim, then supporting, then tangential), and inside a tier they are
// dealt round-robin across angles. A claim's angle is its source's, the search
// angle that found the URL. The agent-count cap scales with the angles that
// produced claims (verifyCap), and when claims are still dropped the run says
// how to extend itself (verifyNote).
export const SELECTION_LINE = 'const rankedClaims = [...allClaims]\n  .sort((a, b) => (impRank[a.importance] - impRank[b.importance]) || (qualRank[a.sourceQuality] - qualRank[b.sourceQuality]))\n  .slice(0, MAX_VERIFY_CLAIMS)\n';

/**
 * Take items round-robin across the groups keyOf names, each group in the
 * order given, groups in order of first appearance, up to cap. With rankOf,
 * the items are first split into tiers by that number: the lowest tier is
 * dealt out completely before the next starts, so a cap spends its slots on
 * the best tier first. Deterministic, so the pick at cap K is a prefix of the
 * pick at any larger cap (the tier picks concatenate): a run resumed with
 * resumeFromRunId and a raised cap keeps every verify call it already made
 * and appends the rest. The source of this and the two functions below is
 * written into the fork, so each stays self-contained.
 */
export function pickRoundRobin(items, keyOf, cap, rankOf) {
  const ranks = rankOf ? [...new Set(items.map(rankOf))].sort((a, b) => a - b) : [0];
  const out = [];
  for (const rank of ranks) {
    const groups = new Map();
    for (const item of items) {
      if (rankOf && rankOf(item) !== rank) continue;
      const key = keyOf(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const queues = [...groups.values()];
    for (let i = 0; out.length < cap && queues.some((q) => i < q.length); i++) {
      for (const q of queues) {
        if (out.length >= cap) break;
        if (i < q.length) out.push(q[i]);
      }
    }
  }
  return out;
}

/** The verify cap: the preset, lifted to a per-angle floor, clamped to the ceiling. */
export function verifyCap(budget, angles) {
  return Math.min(budget.maxVerifyCeiling, Math.max(budget.maxVerifyClaims, budget.minPerAngle * angles));
}

/**
 * What a run that dropped claims says about extending itself: up to the deep
 * ceiling, or every claim once past it. The script cannot read its own run
 * id, so the caller supplies the id the Workflow tool returned. The rerun
 * must repeat the original args, since a changed depth or budget field (votes,
 * say) changes every verify prompt and misses the cache. Extra agents are the
 * added verify votes plus the one synthesis that reruns.
 */
export function verifyNote({ verified, total, angles, votes, deepCeiling }) {
  if (verified >= total) return '';
  const n = verified < deepCeiling ? Math.min(total, deepCeiling) : total;
  return 'Verified ' + verified + ' of ' + total + ' claims (' + angles + ' angles). To verify more of these same claims, re-run the same script copy with resumeFromRunId set to this run\'s id and the same args as this call (its question, depth, and every budget field it passed), adding budget.maxVerifyClaims: ' + n + ' (about ' + ((n - verified) * votes + 1) + ' more agents, up to twice that if votes are retried). A rerun whose upper bound is above the confirmation line needs args.confirmedMaxAgents, after the user confirms its token total; the fork\'s refusal names the number.';
}

const SELECTION_REPLACEMENT = `${pickRoundRobin.toString()}
${verifyCap.toString()}
${verifyNote.toString()}
const claimAngle = new Map(allSources.flatMap(s => s.claims.map(c => [c, s.angle])))
const claimPosition = new Map(allSources.flatMap(s => s.claims.map((c, i) => [c, s.claims.slice(0, i).filter(p => p.importance === c.importance).length])))
const anglesWithClaims = new Set(allClaims.map(c => claimAngle.get(c))).size
const rankedClaims = pickRoundRobin([...allClaims]
  .sort((a, b) => (impRank[a.importance] - impRank[b.importance]) || (qualRank[a.sourceQuality] - qualRank[b.sourceQuality]) || (claimPosition.get(a) - claimPosition.get(b))),
  c => claimAngle.get(c), verifyCap(BUDGET, anglesWithClaims), c => impRank[c.importance])
const VERIFY_NOTE = verifyNote({ verified: rankedClaims.length, total: allClaims.length, angles: anglesWithClaims, votes: VOTES_PER_CLAIM, deepCeiling: DEPTH_PRESETS.deep.maxVerifyCeiling })
if (VERIFY_NOTE) log(VERIFY_NOTE)
// Per issue #1008: args.claims returns the claims behind the report. It must change no agent's prompt or options, so a finished run resumed with it starts no agent.
const claimsField = () => ARGS_OBJ.claims !== true ? {} : { claims: {
  confirmed: confirmed.map(c => ({ claim: webText(c.claim), source: webText(c.sourceUrl), quote: webText(c.quote), vote: (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes })),
  unchecked: allClaims.filter(c => !rankedClaims.includes(c)).map(c => ({ claim: webText(c.claim), source: webText(c.sourceUrl), angle: claimAngle.get(c), importance: c.importance })),
} }
`;

// Every result after verify carries the note, and the claims when asked for: the two early returns (all
// refuted or unverified, synthesis failed) and the final one.
export const NOTE_EARLY_LINE = '    stats: { angles: scope.angles.length, sources: allSources.length, claims: allClaims.length, verified: voted.length,';
const NOTE_EARLY_REPLACEMENT = '    ...(VERIFY_NOTE ? { verifyNote: VERIFY_NOTE } : {}),\n    ...(TIER_NOTE ? { tierNote: TIER_NOTE } : {}),\n    ...claimsField(),\n' + NOTE_EARLY_LINE;
export const NOTE_FINAL_LINE = '  question: QUESTION,\n  ...report,\n';
const NOTE_FINAL_REPLACEMENT = NOTE_FINAL_LINE + '  ...(VERIFY_NOTE ? { verifyNote: VERIFY_NOTE } : {}),\n  ...(TIER_NOTE ? { tierNote: TIER_NOTE } : {}),\n  ...claimsField(),\n';

// Source tier versus content (issue #295). Native tells a verifier to refute
// for "low-quality source for strong claim / marketing fluff", so a faithfully
// quoted named practitioner's opinion was refuted 0-3 and the synthesis
// reported no guidance. The fork splits the two questions: a verifier refutes
// only when the source does not say the claim (unsupported, contradicted,
// outdated) and labels the rest with basis "weak-source"; the tally then turns
// any refute whose basis is weak-source into a surviving vote, so the script
// enforces it even when a verifier ignores the prompt, and the run reports the
// split (tierNote). `\\n` here is the literal backslash-n of the JS source.
/**
 * What a run that kept weak-source claims says about the split: claims refuted
 * on content, claims kept with a weak-source label, and how many of those the
 * native tally would have refuted on source weakness alone. Empty when no
 * surviving claim carries the label. Written into the fork, so self-contained.
 */
export function tierNote(voted) {
  const refuted = voted.filter((c) => c.isRefuted).length;
  const weak = voted.filter((c) => c.survives && c.weakVotes > 0).length;
  const rescued = voted.filter((c) => c.rescued).length;
  if (!weak && !rescued) return '';
  const claims = (n) => n + (n === 1 ? ' claim' : ' claims');
  return 'Source tier: ' + claims(refuted) + ' refuted on content; ' + claims(weak) + ' kept with a weak-source label (faithfully quoted opinion, vendor, or forum material), ' + rescued + ' of those would have been refuted on source weakness alone.';
}
const TIER_NOTE_DEFS = `${tierNote.toString()}
const TIER_NOTE = tierNote(voted)
if (TIER_NOTE) log(TIER_NOTE)
`;
export const TIER_PINS = [
  ['required: ["refuted", "evidence", "confidence"]', 'required: ["refuted", "basis", "evidence", "confidence"]'],
  ['    refuted: { type: "boolean" },\n', '    refuted: { type: "boolean" },\n    basis: { enum: ["supported", "weak-source", "unsupported", "contradicted", "outdated"] },\n'],
  [
    '  "3. Is the source quality sufficient for the claim\'s strength? (extraordinary claims need primary sources)\\n" +\n',
    '  "3. What tier is the source: primary data or a named first-hand account; named practitioner opinion; vendor marketing, press release, or forum post? Set basis=weak-source when the source says the claim faithfully but is opinion, marketing or forum material, or gives no data for a strong claim. The tier is a label for the synthesis, never a ground to refute, and this holds even when the research question sets a source-quality rubric: the rubric decides weight, not whether the source says it.\\n" +\n',
  ],
  [
    '  "5. Is this a marketing claim / press release / cherry-picked benchmark / forum speculation?\\n\\n" +\n  "**refuted=true** if: unsupported by quote / contradicted / low-quality source for strong claim / outdated / marketing fluff.\\n" +\n  "**refuted=false** ONLY if: claim is well-supported, current, and source quality matches claim strength.\\n" +\n  "Default to refuted=true if uncertain.',
    '  "5. Does a quoted marketing claim, press release or benchmark overstate what the source itself shows? An overstatement is unsupported; a faithful quote from a weak source is weak-source.\\n\\n" +\n  "**refuted=true** only if the claim is unsupported by the quote or page (misquoted, overreached, misread), contradicted by credible evidence, or outdated; set basis to that reason.\\n" +\n  "**refuted=false** otherwise: basis supported, or weak-source when the source says it faithfully but carries little weight. Never refute a claim only because its source is opinion, vendor material, a forum, or lacks data.\\n" +\n  "Default to refuted=true if you cannot confirm the source says it.',
  ],
  [
    '      const valid = verdicts.filter(Boolean)\n',
    '      // Per issue #295: a refute whose basis is weak-source is a label, not a vote against.\n      const valid = verdicts.filter(Boolean).map(v => (v.refuted && v.basis === "weak-source") ? { ...v, refuted: false, tierOnly: true } : v)\n      const weakVotes = valid.filter(v => v.basis === "weak-source").length\n      const tierOnlyVotes = valid.filter(v => v.tierOnly).length\n',
  ],
  [
    '      return { ...claim, verdicts: valid, refutedVotes: refuted, erroredVotes: errored, survives, isRefuted }',
    '      return { ...claim, verdicts: valid, refutedVotes: refuted, erroredVotes: errored, survives, isRefuted, weakVotes, tierOnlyVotes, rescued: survives && refuted + tierOnlyVotes >= REFUTATIONS_REQUIRED }',
  ],
  [
    'const unverified = voted.filter(c => !c.survives && !c.isRefuted)\n',
    'const unverified = voted.filter(c => !c.survives && !c.isRefuted)\n' + TIER_NOTE_DEFS,
  ],
  [
    '+ webText(c.sourceQuality) + ")\\n" +\n    "Quote: ',
    '+ webText(c.sourceQuality) + ")" + (c.weakVotes > 0 ? " \\xB7 Weak source: " + c.weakVotes + "/" + c.verdicts.length + " verifiers found it faithfully quoted from opinion, vendor, or forum material" : "") + "\\n" +\n    "Quote: ',
  ],
  [
    'single source or blog-quality).\\n" +\n',
    'single source or blog-quality). A claim marked Weak source is a faithful quote of opinion, vendor or forum material; report it as what it is (for example, one named practitioner advises), never as established fact, and do not rest a recommendation on such claims alone.\\n" +\n',
  ],
];


// Search to fetch order (issue #665). Native runs this stage as a pipeline()
// with no barrier: each search's results are deduped against the shared `seen`
// set and fetch budget, and its fetches start, the moment that search
// finishes. So the agent() call order, which angle a shared URL is credited
// to, and which results the budget drops all follow completion order, and a
// Workflow resume, which replays agent() calls by position, diverges at the
// first fetch that starts in a different place. The fork runs every search
// first, then dedups in scope.angles order and starts every fetch in that
// fixed order. The stage-two body is kept whole: it returns its fetch thunks
// instead of starting them.
export const FETCH_ORDER_PINS = [
  [
    'const searchResults = await pipeline(\n  scope.angles,\n\n  angle => agent(SEARCH_PROMPT(angle), {\n',
    '// Per issue #665: every search first, then dedup and fetch in angle order.\nconst searchOutcomes = await parallel(scope.angles.map(angle => () => agent(SEARCH_PROMPT(angle), {\n',
  ],
  [
    '    return { angle: angle.label, results: r.results }\n  }),\n\n  searchResult => {\n',
    '    return { angle: angle.label, results: r.results }\n  })))\n\nconst fetchThunks = searchResult => {\n',
  ],
  ['    return parallel(\n      novel.map(source => () => {\n', '    return (\n      novel.map(source => () => {\n'],
  [
    'claims: [] }\n        })\n      })\n    )\n  }\n)\n',
    'claims: [] }\n        })\n      })\n    )\n  }\nconst searchResults = await parallel(searchOutcomes.filter(Boolean).flatMap(fetchThunks))\n',
  ],
];

// Fetch slots dealt across angles (issue #716). Native, and the order above,
// fill the slots angle by angle, so at light depth the first one or two angles
// take every slot and the rest are dropped before fetch, which the synthesis
// then reports as no claim surviving. The fork keeps each angle's results in
// relevance order as that angle's queue and deals one result per angle per
// round, in scope.angles order: a duplicate or a budget drop does not use the
// angle's turn, so it draws its next result in the same turn. The native
// per-result test (dedup, slot count, bounded overflow) is kept whole as
// takeResult and applied in deal order. The fetch calls start in deal order, so
// a resume with a raised cap keeps every fetch before the first added one. The
// smaller cap's picks are not a prefix of the larger's when fetchOverflow is
// above zero: an overflow pick moves back behind the results the larger cap adds.
export const FETCH_DEAL_PINS = [
  [
    'const fetchThunks = searchResult => {\n    const sorted = [...searchResult.results].sort((a, b) => relRank[a.relevance] - relRank[b.relevance])\n    const novel = sorted.filter(r => {\n',
    '// Per issue #716: slots are dealt round-robin across angles, one result per angle per round.\nconst takeResult = (searchResult, r) => {\n',
  ],
  [
    '      fetchSlots--\n      return true\n    })\n    if (novel.length < searchResult.results.length) {\n      log(searchResult.angle + ": " + novel.length + " novel (" + (searchResult.results.length - novel.length) + " filtered)")\n    }\n    return (\n      novel.map(source => () => {\n',
    `      fetchSlots--
      return true
    }
const dealFetches = outcomes => {
  const queues = outcomes.map(o => ({ o, queue: [...o.results].sort((a, b) => relRank[a.relevance] - relRank[b.relevance]), taken: 0 }))
  const picks = []
  while (queues.some(q => q.queue.length > 0)) {
    for (const q of queues) {
      while (q.queue.length > 0) {
        const r = q.queue.shift()
        if (takeResult(q.o, r)) { picks.push({ angle: q.o.angle, novel: [r] }); q.taken++; break }
      }
    }
  }
  for (const q of queues) {
    if (q.taken < q.o.results.length) log(q.o.angle + ": " + q.taken + " novel (" + (q.o.results.length - q.taken) + " filtered)")
    if (q.taken === 0 && q.o.results.length > 0) log(q.o.angle + ": " + q.o.results.length + " results, none fetched for this angle (dropped, or duplicates of another angle's); it is not answered in the negative")
  }
  return { picks, fetchedPerAngle: Object.fromEntries(scope.angles.map(a => [a.label, queues.filter(q => q.o.angle === a.label).reduce((n, q) => n + q.taken, 0)])) }
}
const { picks: fetchPicks, fetchedPerAngle } = dealFetches(searchOutcomes.filter(Boolean))
const fetchThunks = searchResult => {
    return (
      searchResult.novel.map(source => () => {
`,
  ],
  [
    'const searchResults = await parallel(searchOutcomes.filter(Boolean).flatMap(fetchThunks))\n',
    'const searchResults = await parallel(fetchPicks.flatMap(fetchThunks))\n',
  ],
  ['    budgetDropped: budgetDropped.length,\n', '    budgetDropped: budgetDropped.length,\n    fetchedPerAngle,\n'],
];

// Empty fetches refilled (issue #971). Every pick is made before the first
// fetch returns, so a fetch that comes back with no claims has spent its slot.
// After the fetch round the fork fetches as many unused results from
// budgetDropped, once: each angle that lost a source draws its own next result,
// and what it cannot supply is dealt one per angle per round, those angles
// first. Empty is no claims or a null result. null is a skipped agent or one
// that died, which the script cannot tell apart, so both count. A spent token
// budget makes every further agent() call throw, so it gets no refill. These
// run after LOOKUP_PINS, whose stats anchor they would otherwise break.
export const REFILL_PINS = [
  [
    'const searchResults = await parallel(fetchPicks.flatMap(fetchThunks))\n',
    `// Per issue #971: one extra round replaces the fetches that came back empty.
const firstRound = await parallel(fetchPicks.flatMap(fetchThunks))
const lostAngles = budget.remaining() > 0 ? fetchPicks.filter((p, i) => !firstRound[i] || firstRound[i].claims.length === 0).map(p => p.angle) : []
const refillPicks = lost => {
  const picks = []
  const takeSpare = angle => {
    const spare = budgetDropped.find(r => r.angle === angle && !seen.has(normURL(r.url)))
    if (!spare) return false
    const key = normURL(spare.url)
    seen.set(key, { angle, title: spare.title })
    budgetDropped.splice(budgetDropped.indexOf(spare), 1)
    picks.push({ angle, novel: [spare] })
    return true
  }
  let owed = lost.filter(angle => !takeSpare(angle)).length
  const order = [...new Set([...lost, ...scope.angles.map(a => a.label)])]
  for (let took = true; owed > 0 && took; ) {
    took = false
    for (const angle of order) if (owed > 0 && takeSpare(angle)) { owed--; took = true }
  }
  return picks
}
const refill = refillPicks(lostAngles)
// Per issue #986: a drop whose URL was fetched for another angle is a duplicate. seen holds the fetched URLs.
for (let i = budgetDropped.length - 1; i >= 0; i--) {
  const dupOf = seen.get(normURL(budgetDropped[i].url))
  if (dupOf) dupes.push({ ...budgetDropped.splice(i, 1)[0], dupOf })
}
if (refill.length > 0) log("Refill: " + lostAngles.length + " fetches came back empty; fetching " + refill.length + " unused results in one extra round (" + refill.map(p => p.angle).join(", ") + ")")
for (const p of refill) fetchedPerAngle[p.angle]++
const searchResults = firstRound.concat(refill.length > 0 ? await parallel(refill.flatMap(fetchThunks)) : [])
// Per issue #981: fetchedPerAngle counts results dealt. This counts the pages that gave a claim, 0 for an angle with none.
const sourcesWithClaimsPerAngle = Object.fromEntries(scope.angles.map(a => [a.label, searchResults.filter(s => s && s.angle === a.label && s.claims.length > 0).length]))
`,
  ],
  ['claims: allClaims.length, verified: voted.length,', 'claims: allClaims.length, verified: voted.length, slotsRefilled: refill.length, sourcesWithClaimsPerAngle,', 2],
  ['claims: 0, dupes: dupes.length }', 'claims: 0, dupes: dupes.length, slotsRefilled: refill.length, sourcesWithClaimsPerAngle }'],
  ['    fetchedPerAngle,\n', '    fetchedPerAngle,\n    slotsRefilled: refill.length, sourcesWithClaimsPerAngle,\n'],
];

// Verify votes cast without a lookup (issue #666). Native counts every vote,
// so a verifier whose web tools were refused (at a usage limit, say) and who
// voted from memory counts as verification, and the run's completion check
// still passes. The fork asks each vote whether it read a page with a tool
// (sourceChecked), reruns each vote that did not once, in a second pass
// started after the first in claim then voter order, and never counts a vote
// still without a lookup. Its claim is decided only when the counted votes
// settle it whatever each missing vote would have said, read as a cast vote
// of either sign; otherwise it stays unverified with a reason, which the
// synthesis prompt, the no-confirmation summaries and the per-claim log line
// all tell apart from an infrastructure failure. stats reports both counts,
// and agentCalls counts the retries. Native's own verify starts are already in claim then voter
// order: run wf_7af73ed2-8c1's journal records 247, then 294, verify starts in
// that order, broken only at a pause and resume. The schema and prompt
// anchors are the source-tier patches' output, so these run after TIER_PINS.
export const LOOKUP_PINS = [
  ['required: ["refuted", "basis", "evidence", "confidence"]', 'required: ["refuted", "basis", "sourceChecked", "evidence", "confidence"]'],
  [
    '    basis: { enum: ["supported", "weak-source", "unsupported", "contradicted", "outdated"] },\n',
    '    basis: { enum: ["supported", "weak-source", "unsupported", "contradicted", "outdated"] },\n    sourceChecked: { type: "boolean" },\n',
  ],
  [
    'Default to refuted=true if you cannot confirm the source says it.\\n\\nStructured output only.',
    'Default to refuted=true if you cannot confirm the source says it.\\n\\n" +\n  "Set sourceChecked=true only if, during this vote, you read the claim\'s source or another page with a tool (WebFetch or WebSearch). If your tools are unavailable or refused, set sourceChecked=false: that is honest and expected, and the vote is rerun rather than counted.\\n\\nStructured output only.',
  ],
  [
    'const voted = (await parallel(\n  rankedClaims.map(claim => () =>\n    parallel(\n      Array.from({ length: VOTES_PER_CLAIM }, (_, v) => () =>\n        agent(VERIFY_PROMPT(claim, v), {\n          label: "v" + v + ":" + quotedLabel(claim.claim),\n',
    '// Per issue #666: one first pass, then one retry of each vote cast without a lookup.\nconst castVote = (claim, v, retry) =>\n        agent(VERIFY_PROMPT(claim, v), {\n          label: "v" + v + (retry ? " retry" : "") + ":" + quotedLabel(claim.claim),\n',
  ],
  [
    '        })\n      )\n    ).then(verdicts => {\n',
    `        })
const firstVotes = await parallel(
  rankedClaims.map(claim => () =>
    parallel(Array.from({ length: VOTES_PER_CLAIM }, (_, v) => () => castVote(claim, v, false)))
  )
)
const noLookup = vote => Boolean(vote) && vote.sourceChecked !== true
const retrySlots = []
firstVotes.forEach((votes, c) => (votes || []).forEach((vote, v) => { if (noLookup(vote)) retrySlots.push([c, v]) }))
if (retrySlots.length > 0) log("Verify: " + retrySlots.length + " votes made no web lookup; rerunning each once")
const retryVotes = await parallel(retrySlots.map(([c, v]) => () => castVote(rankedClaims[c], v, true)))
const finalVotes = firstVotes.map(votes => [...(votes || [])])
retrySlots.forEach(([c, v], i) => { finalVotes[c][v] = retryVotes[i] || { ...finalVotes[c][v], retryErrored: true } })
const NO_LOOKUP = { firstPass: retrySlots.length, afterRetry: finalVotes.flat().filter(noLookup).length }
if (NO_LOOKUP.afterRetry > 0) log("Verify: " + NO_LOOKUP.afterRetry + " votes still made no web lookup after a rerun; they are not counted")
const voted = (await parallel(
  rankedClaims.map((rankedClaim, c) => () =>
    Promise.resolve(finalVotes[c]).then(cast => {
      const noLookupVotes = cast.filter(noLookup).length
      const claim = { ...rankedClaim, noLookupVotes, noLookupRetryErrored: cast.filter(vote => noLookup(vote) && vote.retryErrored).length }
      const verdicts = cast.map(vote => noLookup(vote) ? null : vote)
`,
  ],
  ['      const errored = VOTES_PER_CLAIM - valid.length\n', '      const errored = VOTES_PER_CLAIM - valid.length - claim.noLookupVotes\n'],
  [
    '      const survives = valid.length >= REFUTATIONS_REQUIRED && refuted < REFUTATIONS_REQUIRED\n',
    '      const survives = valid.length + claim.noLookupVotes >= REFUTATIONS_REQUIRED && refuted + claim.noLookupVotes < REFUTATIONS_REQUIRED\n',
  ],
  ['(errored > 0 ? " (" + errored + " errored)" : "")', '(errored > 0 ? " (" + errored + " errored)" : "") + (claim.noLookupVotes > 0 ? " (" + claim.noLookupVotes + " no lookup)" : "")'],
  [
    'const toUnverified = c => ({ claim: webText(c.claim), erroredVotes: c.erroredVotes, validVotes: c.verdicts.length, source: webText(c.sourceUrl) })',
    `const noLookupReason = c => [
  c.noLookupVotes - c.noLookupRetryErrored > 0 ? (c.noLookupVotes - c.noLookupRetryErrored) + " vote(s) made no web lookup, even when rerun" : "",
  c.noLookupRetryErrored > 0 ? c.noLookupRetryErrored + " vote(s) made no web lookup and errored when rerun" : "",
].filter(Boolean).join("; ")
const toUnverified = c => ({ claim: webText(c.claim), erroredVotes: c.erroredVotes, validVotes: c.verdicts.length, source: webText(c.sourceUrl), ...(c.noLookupVotes > 0 ? { noLookupVotes: c.noLookupVotes, reason: noLookupReason(c) } : {}) })
// Why claims went unverified, split by cause, for the summaries written when nothing is confirmed.
const unverifiedCauses = list => {
  const noLookup = list.filter(c => c.noLookupVotes > 0).length
  return [
    list.length - noLookup > 0 ? (list.length - noLookup) + " because verifier agents failed (likely rate-limiting or API errors)" : "",
    noLookup > 0 ? noLookup + " because a verifier made no web lookup, even when rerun" : "",
  ].filter(Boolean).join(" and ")
}`,
  ],
  [
    '" verifier panels failed (likely rate-limiting or API errors). This is an infrastructure failure, not a research finding.',
    '" claims went unverified, " + unverifiedCauses(unverified) + ". This is a verification failure, not a research finding.',
  ],
  ['" could not be verified (verifier agents failed). No claims survived.', '" could not be verified (" + unverifiedCauses(unverified) + "). No claims survived.'],
  ['claims: allClaims.length, verified: voted.length,', 'claims: allClaims.length, verified: voted.length, noLookupVotesFirstPass: NO_LOOKUP.firstPass, noLookupVotesAfterRetry: NO_LOOKUP.afterRetry,', 2],
  ['    budgetDropped: budgetDropped.length,\n', '    budgetDropped: budgetDropped.length,\n    noLookupVotesFirstPass: NO_LOOKUP.firstPass, noLookupVotesAfterRetry: NO_LOOKUP.afterRetry,\n'],
  ['(voted.length * VOTES_PER_CLAIM) + 1,', '(voted.length * VOTES_PER_CLAIM) + NO_LOOKUP.firstPass + 1,'],
  ['verifier agents failed; neither confirmed nor refuted)\\n" +', 'verifier agents failed or made no web lookup; neither confirmed nor refuted)\\n" +'],
  [
    '+ c.erroredVotes + "/" + VOTES_PER_CLAIM + " votes errored)")',
    '+ [c.erroredVotes > 0 || !(c.noLookupVotes > 0) ? c.erroredVotes + "/" + VOTES_PER_CLAIM + " votes errored" : "", c.noLookupVotes > 0 ? noLookupReason(c) : ""].filter(Boolean).join("; ") + ")")',
  ],
  [
    '"\\n\\nMention in caveats that " + unverified.length + " claim(s) could not be verified due to infrastructure errors."',
    '"\\n\\nMention in caveats that " + unverified.filter(c => !(c.noLookupVotes > 0)).length + " claim(s) could not be verified due to infrastructure errors" + (unverified.some(c => c.noLookupVotes > 0) ? " and " + unverified.filter(c => c.noLookupVotes > 0).length + " because a verifier made no web lookup, even when rerun" : "") + "."',
  ],
];

// How a session runs the fork. The Workflow tool runs a script only from the
// working directory, an added directory, or the session scratchpad, so the
// stable path under ~/.claude is refused (issue #139); copy it first.
const RUN_HINT = 'copy it into the session scratchpad and run Workflow({scriptPath: <that copy>, args: {question, depth, budget?, confirmedMaxAgents?}}), stating the depth and adding confirmedMaxAgents only for a run above a capped deep run that the user confirmed by its token total; the Workflow tool only runs a script inside the working directory, an added directory, or the scratchpad';

const QUESTION_LINE = 'const QUESTION = (typeof args === "string" && args.trim()) || ""';
const QUESTION_REPLACEMENT = `const QUESTION = (typeof args === "string" && args.trim()) || (typeof ARGS_OBJ.question === "string" && ARGS_OBJ.question.trim()) || ""
// Per-stage model pins. Conservative by default: the wide fan-out (search,
// fetch, verify) runs on Sonnet; judgment (scope, synthesize) on Opus.
// Override any stage via args.models.
const MODELS = Object.assign(
  { scope: "opus", search: "sonnet", fetch: "sonnet", verify: "sonnet", synthesize: "opus" },
  ARGS_OBJ.models || {}
)
log("Models: scope=" + MODELS.scope + " search=" + MODELS.search + " fetch=" + MODELS.fetch + " verify=" + MODELS.verify + " synthesize=" + MODELS.synthesize)
// Per-stage effort pins, so a max-effort session does not run a decomposition
// step or every Sonnet searcher at max. Override any stage via args.efforts.
const EFFORTS = Object.assign(
  { scope: "medium", search: "medium", fetch: "medium", verify: "medium", synthesize: "high" },
  ARGS_OBJ.efforts || {}
)
for (const k of ["scope", "search", "fetch", "verify", "synthesize"]) {
  if (!["low", "medium", "high", "xhigh", "max"].includes(EFFORTS[k])) return { error: "args.efforts." + k + " must be low, medium, high, xhigh or max, got " + JSON.stringify(EFFORTS[k]) }
}
log("Efforts: scope=" + EFFORTS.scope + " search=" + EFFORTS.search + " fetch=" + EFFORTS.fetch + " verify=" + EFFORTS.verify + " synthesize=" + EFFORTS.synthesize)
// Every stage runs as one plugin agent. The default workflow agent type carries
// shell and edit tools, connected accounts, the skill list and the repo's
// instruction and memory files into every call, and a page an agent reads can
// try to give it orders. The stage agent holds web and read tools only: no
// shell, no edit tool, no connected account.
const AGENT_TYPE = "house-rules:deep-research-stage"`;

// Every session on the machine lists this entry, so it points at the skill that
// holds the launch steps and repeats none of them.
const META = (version, sha) => `export const meta = {
  name: 'deep-research-pinned',
  description: 'Deep research harness with per-stage model pins and a depth-scaled budget: fan-out web searches, fetch sources, adversarially verify claims, synthesize a cited report.',
  whenToUse: 'House fork of the bundled deep-research workflow (Claude Code ${version}, native body sha256 ${sha.slice(0, 12)}). Load the house-rules:run-deep-research skill before any launch: it holds the args, asks the user for the depth and the verify setting, and has a large run confirmed (confirmedMaxAgents). Run it from a copy in the session scratchpad.',
  phases: [{"title":"Scope","detail":"Decompose question (from args) into 5 search angles"},{"title":"Search","detail":"5 parallel WebSearch agents, one per angle"},{"title":"Fetch","detail":"URL-dedup, fetch the top sources the depth allows, extract falsifiable claims"},{"title":"Verify","detail":"Adversarial vote per claim, count and quorum set by the depth"},{"title":"Synthesize","detail":"Merge semantic dupes, rank by confidence, cite sources"}],
}

`;

export function sha256(s) { return createHash('sha256').update(s).digest('hex'); }

// The marker --install writes into the fork so `house doctor` can tell a
// current fork from a stale one (#367): this script's own hash (any change to
// what it generates changes it, so a fork built by another version never
// matches) and a hash of the whole fork with the marker line removed (so an
// edit anywhere, the meta block included, never matches either). house doctor
// reads both with the same definitions; a fork with no marker predates the
// check and reads as stale.
export const FORK_MARKER = '// house-fork-build: ';
export function forkBuildId() { return sha256(readFileSync(fileURLToPath(import.meta.url))).slice(0, 12); }

/**
 * Find the installed Claude Code binary: --binary, $CLAUDE_BINARY, `claude` on
 * PATH, else the newest versions/ entry. An explicit --binary is never mixed
 * into the fallback chain: given and invalid, it throws rather than silently
 * reporting on a different binary.
 */
export function locateBinary(explicit) {
  if (explicit !== undefined) {
    let isFile = false;
    try { isFile = statSync(explicit).isFile(); } catch { /* not found */ }
    if (!isFile) throw new Error(`--binary path is not a readable file: ${explicit}`);
    return explicit;
  }
  const candidates = [];
  if (process.env.CLAUDE_BINARY) candidates.push(process.env.CLAUDE_BINARY);
  try {
    const onPath = execFileSync('sh', ['-c', 'command -v claude'], { encoding: 'utf8' }).trim();
    if (onPath) candidates.push(realpathSync(onPath));
  } catch { /* not on PATH */ }
  const versionsDir = join(homedir(), '.local', 'share', 'claude', 'versions');
  if (existsSync(versionsDir)) {
    const versions = readdirSync(versionsDir).filter((v) => /^\d+\.\d+\.\d+/.test(v)).sort(compareSemver);
    if (versions.length) candidates.push(join(versionsDir, versions[versions.length - 1]));
  }
  return candidates.find((c) => { try { return statSync(c).isFile(); } catch { return false; } }) || null;
}

function compareSemver(a, b) {
  const pa = a.split('.').map(Number); const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

export function versionOf(binaryPath) {
  const m = basename(binaryPath).match(/^\d+\.\d+\.\d+(?:[-.][\w.]+)?/);
  return m ? m[0] : 'unknown';
}

/**
 * Pull the native body out of the binary and undo its template-literal escaping.
 * Claude Code 2.1.341 ships the body only as UTF-16LE (no UTF-8 copy, #663), so
 * the UTF-16LE form is searched when the UTF-8 one finds nothing.
 */
export function extractNativeBody(bytes) {
  const found = sliceBody(bytes, 'utf8') ?? sliceBody(bytes, 'utf16le');
  if (found === null) return null;
  let body = found;
  // The script is stored inside a JS template literal, so its backslashes are
  // doubled. Detect that by the URL regex the body always carries.
  if (body.includes(':\\\\/\\\\/')) {
    body = body.replace(/\\\\/g, '\\').replace(/\\`/g, '`').replace(/\\\$\{/g, '${');
  }
  return body;
}

/** The text from BODY_START through the closing brace after BODY_END_ANCHOR, as stored in the given encoding. */
function sliceBody(bytes, encoding) {
  const find = (text, from) => bytes.indexOf(Buffer.from(text, encoding), from);
  const width = encoding === 'utf16le' ? 2 : 1;
  const start = find(BODY_START, 0);
  if (start < 0) return null;
  const endAnchor = find(BODY_END_ANCHOR, start);
  if (endAnchor < 0) return null;
  const close = find('\n}', endAnchor);
  if (close < 0) return null;
  return bytes.slice(start, close + 2 * width).toString(encoding);
}

// A model-map read on args: `args.models`, `args?.models`, `args["models"]`,
// or a `{ models }` destructure off args. Reading merely `typeof args ===
// "object"` proves nothing by itself: the Workflow tool has always accepted
// object args, so that alone cannot signal a native model pin.
const MODEL_MAP_READ = /\bargs\s*\??\.\s*models\b|\bargs\s*\[\s*(['"])models\1\s*\]|\{[^{}]*\bmodels\b[^{}]*\}\s*=\s*args\b/;

/**
 * Slice out just the five agent() option-object regions the PINS anchors
 * locate, keyed on each pin's SCHEMA constant at its call site (`schema:
 * X_SCHEMA`, not the `const X_SCHEMA =` definition). Works whether or not a
 * `model:` property has already been added, which is exactly what
 * sunsetReached needs to check without a false hit from a prose "model:" in a
 * prompt string elsewhere in the body.
 */
function agentOptionRegions(body) {
  const regions = [];
  for (const [from] of PINS) {
    const schemaName = from.match(/([A-Z][A-Z0-9_]*_SCHEMA)/)?.[1];
    if (!schemaName) continue;
    const anchor = new RegExp(`schema\\s*:\\s*${schemaName}\\b`).exec(body);
    if (!anchor) continue;
    const open = body.lastIndexOf('{', anchor.index);
    const close = body.indexOf('}', anchor.index);
    if (open < 0 || close < 0) continue;
    regions.push(body.slice(open, close + 1));
  }
  return regions;
}

/** True when the native workflow no longer needs the fork. */
export function sunsetReached(body) {
  const reasons = [];
  if (agentOptionRegions(body).some((region) => /\bmodel\s*:/.test(region))) {
    reasons.push('native agent() calls now carry a model');
  }
  if (/typeof args === "object"/.test(body) && MODEL_MAP_READ.test(body)) {
    reasons.push('native args now read a per-stage model map (args.models)');
  }
  return reasons;
}

export function rebuild(body, version) {
  let s = body;
  // Order matters: the budget block defines ARGS_OBJ, which the question
  // replacement reads, and both sit above the first use in the native body.
  // The lookup patch reads the note and source-tier patches' output, so it runs
  // after them; the refill patch reads the lookup and deal output, so it runs last.
  const named = (pins, name) => pins.map(([from, to, times = 1]) => [from, to, times, name]);
  for (const [from, to, times = 1, name] of /** @type {Array<[string, string, number?, string?]>} */ ([[BUDGET_LINE, BUDGET_REPLACEMENT], [FETCH_BYPASS_LINE, FETCH_BYPASS_REPLACEMENT], ...named(FETCH_ORDER_PINS, 'fetch order (#665)'), ...named(FETCH_DEAL_PINS, 'fetch deal (#716)'), [QUESTION_LINE, QUESTION_REPLACEMENT], [SELECTION_LINE, SELECTION_REPLACEMENT], [NOTE_EARLY_LINE, NOTE_EARLY_REPLACEMENT, 2], [NOTE_FINAL_LINE, NOTE_FINAL_REPLACEMENT], ...PROMPT_PINS, ...TIER_PINS, ...named(LOOKUP_PINS, 'verify lookup (#666)'), ...named(REFILL_PINS, 'fetch refill (#971)')])) {
    if (s.split(from).length !== times + 1) throw new Error(`anchor not found ${times === 1 ? 'exactly once' : `exactly ${times} times`}${name ? ` for the ${name} patch` : ''}: ${from.trim().split('\n')[0]}`);
    s = s.split(from).join(to);
  }
  for (const [from, to] of PINS) {
    const n = s.split(from).length - 1;
    if (n !== 1) throw new Error(`anchor matched ${n} times, expected 1: ${JSON.stringify(from)}`);
    s = s.replace(from, to);
  }
  const head = META(version, sha256(body));
  return head + `${FORK_MARKER}${forkBuildId()} ${sha256(head + s).slice(0, 12)}\n` + s;
}

function parseArgs(argv) {
  const out = { json: false, force: false };
  for (const a of argv) {
    if (a.startsWith('--binary=')) out.binary = a.slice(9);
    else if (a.startsWith('--baseline=')) out.baseline = a.slice(11);
    else if (a.startsWith('--rebuild=')) out.rebuild = a.slice(10);
    else if (a === '--install') out.install = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'workflows', 'deep-research-tiered.js');
    else if (a.startsWith('--install=')) out.install = a.slice(10);
    else if (a === '--json') out.json = true;
    else if (a === '--force') out.force = true;
    else { console.error(`unknown argument: ${a}`); process.exit(3); }
  }
  if (out.install === '' || out.rebuild === '') {
    console.error('--install= and --rebuild= need a path');
    process.exit(3);
  }
  if (out.install !== undefined && out.rebuild !== undefined) {
    console.error('--install and --rebuild are mutually exclusive');
    process.exit(3);
  }
  if (out.install !== undefined) { out.rebuild = out.install; out.force = true; }
  return out;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const report = { binary: null, version: null, baseline: opts.baseline || BASELINE.sha256, baselineVersion: BASELINE.version };
  const emit = (status, verdict, detail) => {
    Object.assign(report, { status, verdict, detail });
    if (opts.json) console.log(JSON.stringify(report));
    else console.log(`deep-research upstream: ${verdict}${detail ? ` (${detail})` : ''}`);
    process.exit(status);
  };
  let binary;
  try {
    binary = locateBinary(opts.binary);
  } catch (e) { report.binary = opts.binary; emit(3, 'invalid --binary', e.message); }
  report.binary = binary;
  report.version = binary ? versionOf(binary) : null;
  if (!binary) emit(1, 'binary not found', 'pass --binary=<path> or set CLAUDE_BINARY');
  const body = extractNativeBody(readFileSync(binary));
  if (!body) emit(1, 'bundled deep-research script not found in binary', `${binary}; the workflow may have moved or been removed, which is itself a reason to revisit the fork`);
  report.sha256 = sha256(body);
  const reasons = sunsetReached(body);
  if (reasons.length) emit(2, 'SUNSET: delete the fork and run the bundled workflow by name', reasons.join('; '));
  if (opts.rebuild) {
    if (existsSync(opts.rebuild) && !opts.force) {
      emit(3, 'rebuild refused', `refusing to overwrite an existing file without --force: ${opts.rebuild}`);
    }
    try {
      mkdirSync(dirname(opts.rebuild), { recursive: true });
      writeFileSync(opts.rebuild, rebuild(body, report.version));
      report.rebuilt = opts.rebuild;
    } catch (e) { emit(3, 'rebuild refused', e.message); }
  }
  if (report.sha256 !== report.baseline) {
    emit(1, `native script drifted since ${BASELINE.version}`, `installed ${report.version} sha256 ${report.sha256.slice(0, 12)}; ${opts.rebuild ? `fork rebuilt at ${opts.rebuild}; ` : 'rerun with --rebuild=<out.js>; '}then record the new sha in BASELINE`);
  }
  emit(0, `native script unchanged since ${BASELINE.version}`, opts.rebuild ? `fork rebuilt at ${opts.rebuild}${opts.install !== undefined ? `; to run it, ${RUN_HINT}` : ''}` : `installed ${report.version}`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
