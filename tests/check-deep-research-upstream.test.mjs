// Tests for plugins/house/scripts/check-deep-research-upstream.mjs, the
// plugin's builder and checker of the /deep-research fork.
//
// Every sandbox is a throwaway dir under the OS tmpdir. No network calls.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, copyFileSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, mktemp } from './module-files-helpers.mjs';

// ── check-deep-research-upstream.mjs ────────────────────────────
// No installed Claude Code binary is required: each test plants a fake binary
// holding a template-literal-escaped copy of a minimal deep-research body.

const DR_CHECK = join(ROOT, 'plugins/house/scripts/check-deep-research-upstream.mjs');

/** A minimal native body carrying every anchor the fork's pins rely on. */
function fakeNativeBody(overrides = {}) {
  const questionLine = overrides.questionLine ?? 'const QUESTION = (typeof args === "string" && args.trim()) || ""';
  const scope = overrides.scope ?? '{ label: "scope", schema: SCOPE_SCHEMA }';
  // The four fan-out constants and the fetch budget's bypass, the anchors the
  // depth-scaled budget replaces. `budget: false` drops them, for the refusal.
  const budgetLines = overrides.budget === false ? [] : [
    'const VOTES_PER_CLAIM = 3',
    'const REFUTATIONS_REQUIRED = 2',
    'const MAX_FETCH = 15',
    'const MAX_VERIFY_CLAIMS = 25',
  ];
  const bypassLines = overrides.budget === false ? [] : [
    '      if (fetchSlots <= 0 && relRank[r.relevance] >= 1) {',
  ];
  // The search to fetch stage as native writes it: a pipeline() with no
  // barrier, so each search's dedup and fetches start the moment it finishes
  // (issue #665). `fetchOrder: false` renames the call, for the refusal.
  const searchLines = [
    'const seen = new Map()',
    'const dupes = []',
    'const budgetDropped = []',
    'const relRank = { high: 0, medium: 1, low: 2 }',
    'let fetchSlots = MAX_FETCH',
    `const searchResults = await ${overrides.fetchOrder === false ? 'pipelined' : 'pipeline'}(`,
    '  scope.angles,',
    '',
    '  angle => agent(SEARCH_PROMPT(angle), {',
    '    label: "search:" + angle.label, phase: "Search", schema: SEARCH_SCHEMA',
    '  }).then(r => {',
    '    if (!r) return null',
    '    log(angle.label + ": " + r.results.length + " results")',
    '    return { angle: angle.label, results: r.results }',
    '  }),',
    '',
    '  searchResult => {',
    '    const sorted = [...searchResult.results].sort((a, b) => relRank[a.relevance] - relRank[b.relevance])',
    '    const novel = sorted.filter(r => {',
    '      const key = normURL(r.url)',
    '      if (seen.has(key)) {',
    '        dupes.push({ ...r, angle: searchResult.angle, dupOf: seen.get(key) })',
    '        return false',
    '      }',
    ...bypassLines,
    '        budgetDropped.push({ ...r, angle: searchResult.angle })',
    '        return false',
    '      }',
    '      seen.set(key, { angle: searchResult.angle, title: r.title })',
    overrides.dealAnchor === false ? '      fetchSlots -= 1' : '      fetchSlots--',
    '      return true',
    '    })',
    '    if (novel.length < searchResult.results.length) {',
    '      log(searchResult.angle + ": " + novel.length + " novel (" + (searchResult.results.length - novel.length) + " filtered)")',
    '    }',
    '    return parallel(',
    '      novel.map(source => () => {',
    '        const sourceLabel = stripLabelChars(source.url)',
    '        return agent(FETCH_PROMPT(source, searchResult.angle), {',
    '          label: "fetch:" + sourceLabel,',
    '          phase: "Fetch",',
    '          schema: EXTRACT_SCHEMA,',
    '        }).then(ext => {',
    '          if (!ext) return null',
    '          return {',
    '            url: source.url, title: source.title, angle: searchResult.angle,',
    '            sourceQuality: ext.sourceQuality, publishDate: ext.publishDate,',
    '            claims: ext.claims.map(c => ({ ...c, sourceUrl: source.url, sourceQuality: ext.sourceQuality })),',
    '          }',
    '        }).catch(e => {',
    '          log("fetch failed: " + stripLabelChars(source.url) + " - " + stripLabelChars(e.message || e))',
    '          return { url: source.url, title: source.title, angle: searchResult.angle, sourceQuality: "unreliable", claims: [] }',
    '        })',
    '      })',
    '    )',
    '  }',
    ')',
    '',
    'const allSources = searchResults.flat().filter(Boolean)',
    'const allClaims = allSources.flatMap(s => s.claims)',
  ];
  // The native global top-N verify selection the fork replaces with a
  // round-robin across search angles. `selection: false` drops it.
  const selectionLines = overrides.selection === false ? [] : [
    'const rankedClaims = [...allClaims]',
    '  .sort((a, b) => (impRank[a.importance] - impRank[b.importance]) || (qualRank[a.sourceQuality] - qualRank[b.sourceQuality]))',
    '  .slice(0, MAX_VERIFY_CLAIMS)',
  ];
  const lines = [
    '// deep-research: Scope \\u2192 pipeline(Search)',
    ...budgetLines,
    'const URL_HOST_PATTERN = /^[a-z][a-z0-9+.-]*:\\\\/\\\\/(?:www\\\\.)?([^/:?#@\\\\\\\\]+)/i',
    questionLine,
  ];
  // A prose mention of "model:" living outside any agent() option object
  // (e.g. inside a prompt string), for the negative control on trigger 1.
  if (overrides.prose) lines.push(overrides.prose);
  lines.push(
    // The scope and synthesize prompts end as the native ones do (the body is
    // stored template-escaped, so `\n` is written doubled here). `prompts:
    // false` drops that ending, for the refusal.
    `const scope = await agent("Avoid redundancy.${overrides.prompts === false ? '' : '\\\\n\\\\nStructured output only.'}",`,
    `  ${scope}`,
    ')',
    ...searchLines,
    // The verdict schema, verify checklist, tally, and synthesis anchors the
    // source-tier patches rely on (issue #295). `tiers: false` drops them.
    ...(overrides.tiers === false ? [] : [
      'const VERDICT_SCHEMA = {',
      '  type: "object", required: ["refuted", "evidence", "confidence"],',
      '  properties: {',
      '    refuted: { type: "boolean" },',
      '    evidence: { type: "string" },',
      '  },',
      '}',
      '  "3. Is the source quality sufficient for the claim\'s strength? (extraordinary claims need primary sources)\\\\n" +',
      '  "4. Is the claim outdated?\\\\n" +',
      '  "5. Is this a marketing claim / press release / cherry-picked benchmark / forum speculation?\\\\n\\\\n" +',
      '  "**refuted=true** if: unsupported by quote / contradicted / low-quality source for strong claim / outdated / marketing fluff.\\\\n" +',
      '  "**refuted=false** ONLY if: claim is well-supported, current, and source quality matches claim strength.\\\\n" +',
      '  "Default to refuted=true if uncertain.\\\\n\\\\nStructured output only. Evidence MUST be specific."',
      '    "Vote: " + c.refutedVotes + " \\\\xB7 Source: " + webText(c.sourceUrl) + " (" + webText(c.sourceQuality) + ")\\\\n" +',
      '    "Quote: \\\\"" + webText(c.quote) + "\\\\"\\\\n"',
      '  "3. Assign confidence per finding: high (multiple primary sources), low (single source or blog-quality).\\\\n" +',
      '  "4. Write a 3-5 sentence executive summary.\\\\n" +',
      '  ""',
    ]),
    ...selectionLines,
    // The verify stage as native writes it: every vote counts whether or not
    // the verifier looked anything up (issue #666). `lookup: false` renames
    // the tally callback, for the refusal.
    // The result native returns when no source gave a claim. `emptyReturn: false` drops it, for the refusal.
    ...(overrides.emptyReturn === false ? [] : [
      'if (rankedClaims.length === 0) return {',
      '    stats: { angles: scope.angles.length, sources: allSources.length, claims: 0, dupes: dupes.length },',
      '  }',
    ]),
    'phase("Verify")',
    'const voted = (await parallel(',
    '  rankedClaims.map(claim => () =>',
    '    parallel(',
    '      Array.from({ length: VOTES_PER_CLAIM }, (_, v) => () =>',
    '        agent(VERIFY_PROMPT(claim, v), {',
    '          label: "v" + v + ":" + quotedLabel(claim.claim),',
    '          phase: "Verify",',
    '          schema: VERDICT_SCHEMA,',
    '        })',
    '      )',
    `    ).then(${overrides.lookup === false ? 'votes' : 'verdicts'} => {`,
    ...(overrides.tiers === false ? [] : ['      const valid = verdicts.filter(Boolean)']),
    '      const refuted = valid.filter(v => v.refuted).length',
    '      const errored = VOTES_PER_CLAIM - valid.length',
    '      const survives = valid.length >= REFUTATIONS_REQUIRED && refuted < REFUTATIONS_REQUIRED',
    '      const isRefuted = refuted >= REFUTATIONS_REQUIRED',
    '      const mark = survives ? "+" : isRefuted ? "x" : "?"',
    '      log(quotedLabel(claim.claim) + ": " + (valid.length - refuted) + "-" + refuted + (errored > 0 ? " (" + errored + " errored)" : "") + " " + mark)',
    '      return { ...claim, verdicts: valid, refutedVotes: refuted, erroredVotes: errored, survives, isRefuted }',
    '    })',
    '  )',
    ')).filter(Boolean)',
    'const confirmed = voted.filter(c => c.survives)',
    'const killed = voted.filter(c => c.isRefuted)',
    'const unverified = voted.filter(c => !c.survives && !c.isRefuted)',
    'const toUnverified = c => ({ claim: webText(c.claim), erroredVotes: c.erroredVotes, validVotes: c.verdicts.length, source: webText(c.sourceUrl) })',
    'const unverifiedBlock = unverified.length > 0',
    '  ? "\\\\n## Unverified claims (" + unverified.length + " - verifier agents failed; neither confirmed nor refuted)\\\\n" +',
    '    unverified.map(c => "- " + webText(c.claim) + " (" + webText(c.sourceUrl) + ", " + c.erroredVotes + "/" + VOTES_PER_CLAIM + " votes errored)").join("\\\\n") +',
    '    "\\\\n\\\\nMention in caveats that " + unverified.length + " claim(s) could not be verified due to infrastructure errors."',
    '  : ""',
    // The summaries native writes when nothing is confirmed, wrapped so a test can call them.
    'const summaryOf = () => {',
    '  let summary',
    '  if (killed.length === 0 && unverified.length > 0) {',
    '    summary = "Could not verify any claims - all " + unverified.length + " verifier panels failed (likely rate-limiting or API errors). This is an infrastructure failure, not a research finding. Raw extracted claims returned below; retry or verify manually."',
    '  } else if (unverified.length > 0) {',
    '    summary = killed.length + " claims refuted by adversarial verification; " + unverified.length + " could not be verified (verifier agents failed). No claims survived. Research inconclusive."',
    '  }',
    '  return summary',
    '}',
    `const report = await agent("6. List 2-4 open questions that emerged but weren't answered.${overrides.prompts === false ? '' : '\\\\n\\\\nStructured output only.'}",`,
    '  { label: "synthesize", schema: REPORT_SCHEMA }',
    ')',
    ...(overrides.selection === false || overrides.note === false ? [] : [
      'if (confirmed.length === 0) return {',
      '    stats: { angles: scope.angles.length, sources: allSources.length, claims: allClaims.length, verified: voted.length, confirmed: 0 },',
      '  }',
      'if (!report) return {',
      '    confirmed: confirmed.map(c => ({ claim: webText(c.claim), source: webText(c.sourceUrl), quote: webText(c.quote), vote: (c.verdicts.length - c.refutedVotes) + "-" + c.refutedVotes })),',
      '    stats: { angles: scope.angles.length, sources: allSources.length, claims: allClaims.length, verified: voted.length, confirmed: 1 },',
      '  }',
    ]),
    'return {',
    '  question: QUESTION,',
    '  ...report,',
    '  stats: {',
    '    budgetDropped: budgetDropped.length,',
    '    agentCalls: 1 + scope.angles.length + allSources.length + (voted.length * VOTES_PER_CLAIM) + 1,',
    '  },',
    '}',
  );
  return lines.join('\n');
}

function fakeBinary(dir, body) {
  const p = join(dir, '2.1.999');
  writeFileSync(p, Buffer.concat([Buffer.from('\x00junk before `'), Buffer.from(body), Buffer.from('`\x00junk after')]));
  return p;
}

async function unescapedShaOf(body) {
  const mod = await import(pathToFileURL(DR_CHECK).href);
  return mod.sha256(mod.extractNativeBody(Buffer.from(body)));
}

function runDrCheck(args) {
  return spawnSync(process.execPath, [DR_CHECK, ...args], { encoding: 'utf8', env: { ...process.env, CLAUDE_BINARY: '' } });
}

// Eight tests below only read the fork --rebuild writes from the default fake
// body (they check its text or run a block of it in memory), so it is built
// once, on first use; a test that rebuilds from a changed body, or writes
// where the fork lands, still builds its own.
let defaultRebuild;
function rebuiltDefaultFork() {
  defaultRebuild ??= (async () => {
    const dir = mktemp('house-dr-');
    const body = fakeNativeBody();
    const bin = fakeBinary(dir, body);
    const out = join(dir, 'deep-research-pinned.js');
    const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--rebuild=${out}`]);
    return { res, fork: existsSync(out) ? readFileSync(out, 'utf8') : '' };
  })();
  return defaultRebuild;
}

test('deep-research check: unchanged native body against its own baseline exits 0 (negative control)', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, '--json']);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const j = JSON.parse(res.stdout);
  assert.equal(j.version, '2.1.999');
  assert.match(j.verdict, /unchanged/);
});

test('deep-research check: a drifted native body exits 1 and names --rebuild (positive control)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody());
  const res = runDrCheck([`--binary=${bin}`, '--baseline=0000000000000000000000000000000000000000000000000000000000000000']);
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /drifted/);
  assert.match(res.stdout, /--rebuild/);
});

test('deep-research check: native agent() calls carrying a model reach the sunset and exit 2', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody({ scope: '{ label: "scope", schema: SCOPE_SCHEMA, model: "sonnet" }' });
  const bin = fakeBinary(dir, body);
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`]);
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stdout, /SUNSET/);
  assert.match(res.stdout, /carry a model/);
});

test('deep-research check: native args reading a per-stage model map reach the sunset and exit 2', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody({
    questionLine: 'const QUESTION = (typeof args === "object" && args.question) || ""\nconst modelOverrides = args.models || {}',
  });
  const bin = fakeBinary(dir, body);
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`]);
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stdout, /model map/);
});

test('deep-research check: object args alone, with no model-map read, does NOT sunset (negative control)', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody({ questionLine: 'const QUESTION = (typeof args === "object" && args.question) || ""' });
  const bin = fakeBinary(dir, body);
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, '--json']);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const j = JSON.parse(res.stdout);
  assert.match(j.verdict, /unchanged/);
});

test('deep-research check: a prose "model:" mention in a prompt string does NOT sunset (negative control)', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody({ prose: '"Explain the target model: pick the one that fits the audience.",' });
  const bin = fakeBinary(dir, body);
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, '--json']);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const j = JSON.parse(res.stdout);
  assert.match(j.verdict, /unchanged/);
});

test('deep-research check: --rebuild writes a fork with five model pins, a MODELS map, and unescaped regex', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.equal((fork.match(/model: MODELS\./g) || []).length, 5);
  assert.match(fork, /name: 'deep-research-pinned'/);
  assert.match(fork, /ARGS_OBJ\.models/);
  assert.ok(fork.includes(':\\/\\/(?:www\\.)?'), 'template-literal escaping undone');
  assert.ok(!fork.includes('\\\\/'), 'no doubled backslashes remain');
});

test('deep-research check: --rebuild pins an effort on all five agent() calls with an EFFORTS map (issue #230)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.equal((fork.match(/effort: EFFORTS\./g) || []).length, 5);
  assert.match(fork, /synthesize: "high"/);
  assert.match(fork, /ARGS_OBJ\.efforts/);
  assert.match(fork, /log\("Efforts: /);
  assert.match(fork, /efforts: \{scope, search, fetch, verify, synthesize\}/);
});

test('deep-research check: --rebuild forbids tools in the scope and synthesize prompts, once each, before the closing line (issue #230)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const scopeSentence = 'Do not call any tool (no ToolSearch, WebSearch or WebFetch): write the angles from the question text alone. The Search phase runs every query you return.';
  const synthSentence = 'Work only from the claims above. Do not call any tool (no ToolSearch, WebSearch or WebFetch).';
  assert.equal(fork.split(scopeSentence).length - 1, 1);
  assert.equal(fork.split(synthSentence).length - 1, 1);
  assert.ok(fork.includes(`${scopeSentence}\\n\\nStructured output only.",\n  { label: "scope"`));
  assert.ok(fork.includes(`${synthSentence}\\n\\nStructured output only.",\n  { label: "synthesize"`));
});

test('deep-research check: --rebuild refuses when a prompt anchor no longer matches exactly once (issue #230)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ prompts: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /anchor not found exactly once: Avoid redundancy/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

test('deep-research check: --rebuild refuses when a pin anchor no longer matches exactly once', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ scope: '{ label: "scope", schema: SCOPE_SCHEMA, effort: "high" }' }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /SCOPE_SCHEMA/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

test('deep-research check: --rebuild replaces the fixed fan-out with depth presets and bounds the fetch bypass', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(fork, /const DEPTH_PRESETS = \{/);
  assert.match(fork, /const VOTES_PER_CLAIM = BUDGET\.votes/);
  assert.match(fork, /const MAX_VERIFY_CLAIMS = BUDGET\.maxVerifyClaims/);
  assert.ok(!/const VOTES_PER_CLAIM = 3/.test(fork), 'native constant still present');
  assert.ok(!/const MAX_VERIFY_CLAIMS = 25/.test(fork), 'native constant still present');
  assert.match(fork, /fetchSlots <= -BUDGET\.fetchOverflow/);
  assert.ok(!fork.includes('if (fetchSlots <= 0 && relRank[r.relevance] >= 1) {'), 'unbounded bypass still present');
  assert.ok(fork.indexOf('const ARGS_OBJ') < fork.indexOf('const QUESTION ='), 'ARGS_OBJ must be defined before QUESTION reads it');
  assert.equal((fork.match(/const ARGS_OBJ/g) || []).length, 1, 'ARGS_OBJ defined exactly once');
  assert.match(fork, /args\.depth|depth: "light"/);
});

test('deep-research check: --rebuild refuses when the fan-out constants no longer match exactly once', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ budget: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /VOTES_PER_CLAIM/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

test('deep-research check: the rebuilt budget block resolves depth, overrides, and rejects a bad budget', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  // Run just the budget block the way the workflow runtime would: as a
  // function body with `args` and `log` in scope and a top-level return.
  const start = fork.indexOf('const ARGS_OBJ');
  const end = fork.indexOf('\n', fork.indexOf('log("Depth: '));
  const block = fork.slice(start, end);
  const run = (args) => {
    const logs = [];
    const r = new Function('args', 'log', `${block}\nreturn { DEPTH, BUDGET, VOTES_PER_CLAIM, REFUTATIONS_REQUIRED, MAX_FETCH, MAX_VERIFY_CLAIMS }`)(args, (m) => logs.push(m));
    return { ...r, logs };
  };
  const std = run('a plain question string');
  assert.equal(std.DEPTH, 'standard');
  assert.equal(std.VOTES_PER_CLAIM, 3);
  assert.equal(std.MAX_VERIFY_CLAIMS, 15);
  assert.match(std.logs[0], /^Depth: standard/);
  const light = run({ question: 'q', depth: 'light' });
  assert.equal(light.VOTES_PER_CLAIM, 2);
  assert.equal(light.MAX_FETCH, 8);
  const deep = run({ question: 'q', depth: 'deep' });
  assert.equal(deep.MAX_VERIFY_CLAIMS, 30);
  assert.ok(deep.MAX_VERIFY_CLAIMS * deep.VOTES_PER_CLAIM > std.MAX_VERIFY_CLAIMS * std.VOTES_PER_CLAIM, 'deep verifies more than standard');
  assert.equal(run({ question: 'q', depth: 'bogus' }).DEPTH, 'standard', 'unknown depth falls back to standard');
  assert.equal(run({ question: 'q', depth: 'constructor' }).DEPTH, 'standard', 'prototype key is not a preset');
  const over = run({ question: 'q', depth: 'light', budget: { maxVerifyClaims: 40 } });
  assert.equal(over.MAX_VERIFY_CLAIMS, 40, 'args.budget overrides a preset field');
  assert.equal(over.VOTES_PER_CLAIM, 2, 'unlisted fields keep the preset');
  assert.match(run({ question: 'q', budget: { votes: 1, refutationsRequired: 2 } }).error, /refutationsRequired <= votes/);
  assert.match(run({ question: 'q', budget: { maxFetch: -1 } }).error, /maxFetch/);
  assert.match(run({ question: 'q', budget: { votes: '3' } }).error, /votes/);
});

test('deep-research check: the rebuilt effort block applies args.efforts and rejects a level the runtime does not take', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const start = fork.indexOf('const EFFORTS');
  const end = fork.indexOf('\n', fork.indexOf('log("Efforts: '));
  const block = fork.slice(start, end);
  const run = (args) => new Function('ARGS_OBJ', 'log', `${block}\nreturn { EFFORTS }`)(args, () => {});
  assert.deepEqual(run({}).EFFORTS, { scope: 'medium', search: 'medium', fetch: 'medium', verify: 'medium', synthesize: 'high' });
  assert.equal(run({ efforts: { scope: 'low' } }).EFFORTS.scope, 'low');
  assert.equal(run({ efforts: { scope: 'low' } }).EFFORTS.synthesize, 'high', 'unlisted stages keep the default');
  assert.match(run({ efforts: { verify: 'bogus' } }).error, /args\.efforts\.verify/);
  assert.match(run({ efforts: { scope: null } }).error, /args\.efforts\.scope/);
});

const STAGE_AGENT = 'house-rules:deep-research-stage';

/** Run a whole rebuilt fork the way the workflow runtime would, with a stubbed agent(). webText marks what passed through it. */
function runFork(fork, args, agent) {
  const runtime = {
    args, agent, parallel: (thunks) => Promise.all(thunks.map((t) => t())), phase: () => {}, log: () => {}, budget: { remaining: () => Infinity },
    normURL: String, stripLabelChars: String, quotedLabel: String, webText: (s) => `web(${s})`, c: { verdicts: [] },
    impRank: { central: 0, supporting: 1, tangential: 2 }, qualRank: { primary: 0, secondary: 1, blog: 2, forum: 3, unreliable: 4 },
    SEARCH_PROMPT: (angle) => angle.label, FETCH_PROMPT: (source) => source.url, VERIFY_PROMPT: (claim, v) => claim.claim + '#' + v,
    SCOPE_SCHEMA: {}, SEARCH_SCHEMA: {}, EXTRACT_SCHEMA: {}, REPORT_SCHEMA: {},
  };
  return new AsyncFunction(...Object.keys(runtime), fork.replace('export const meta', 'const meta'))(...Object.values(runtime));
}

test('deep-research check: every agent() call in a whole run of the rebuilt fork launches the stage agent, retry and refill passes included', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const calls = [];
  // Fetch A/1 comes back empty, so a refill fetches A/2, and each first voter
  // makes no lookup, so each is retried.
  const agent = async (prompt, opts) => {
    calls.push(opts);
    if (opts.label === 'scope') return { angles: [{ label: 'A' }, { label: 'B' }] };
    if (opts.phase === 'Search') return { results: [1, 2].map((n) => ({ url: `${prompt}/${n}`, title: prompt + n, relevance: 'high' })) };
    if (opts.phase === 'Fetch') return { sourceQuality: 'primary', claims: opts.label === 'fetch:A/1' ? [] : [{ claim: opts.label, importance: 'central' }] };
    if (opts.phase === 'Verify') return { refuted: false, basis: 'supported', sourceChecked: !opts.label.startsWith('v0:'), evidence: 'e', confidence: 'high' };
    return { summary: 's' };
  };
  const out = await runFork(fork, { question: 'q', budget: { maxFetch: 2, fetchOverflow: 0 } }, agent);
  assert.equal(out.error, undefined);
  const labels = calls.map((o) => o.label);
  for (const stage of [/^scope$/, /^search:/, /^fetch:A\/1$/, /^fetch:A\/2$/, /^v\d:/, /^v\d retry:/, /^synthesize$/]) {
    assert.ok(labels.some((l) => stage.test(l)), `no call matched ${stage}: ${labels.join(', ')}`);
  }
  assert.deepEqual(calls.filter((o) => o.agentType !== STAGE_AGENT).map((o) => o.label), []);
});

test('deep-research check: the stage agent the fork names ships with no instruction files and only web and read tools', () => {
  const [plugin, name] = STAGE_AGENT.split(':');
  assert.equal(JSON.parse(readFileSync(join(ROOT, 'plugins/house/.claude-plugin/plugin.json'), 'utf8')).name, plugin);
  const head = readFileSync(join(ROOT, `plugins/house/agents/${name}.md`), 'utf8').split('\n---')[0];
  assert.match(head, new RegExp(`^name: ${name}$`, 'm'));
  assert.match(head, /^omitClaudeMd: true$/m);
  const tools = (head.match(/^tools: (.*)$/m)?.[1] ?? '').split(',').map((t) => t.trim()).sort();
  assert.deepEqual(tools, ['Grep', 'Read', 'WebFetch', 'WebSearch']);
});

// The budget block through the confirmation check that follows its Depth log line.
const confirmBlock = (fork, start) => fork.slice(start, fork.indexOf('\n}\n', fork.indexOf('log("Depth: ')) + 3);

// Issue #873: a run whose upper bound is above a deep run at its default verify
// cap (284 agents) is refused before any agent is spawned unless args carry
// confirmedMaxAgents at least that large. The bound counts the scope agent, up
// to 6 search agents (the scope schema's maxItems), maxFetch + fetchOverflow
// fetches plus their refill (#971, up to the 36 results six searches return),
// every verify vote at the ceiling and again as a retry, and the synthesis:
// 8 + 36 + 2 x 40 x 3 for deep. The claims voted on are also at most 5 (the
// extract schema's maxItems) per maxFetch + fetchOverflow source (#1059). The block is run as the
// workflow runtime would, so a refusal is the block's own early return.
test('deep-research check: the rebuilt fork refuses a run above a capped deep run with no confirmation, and says how to proceed (issue #873)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const start = fork.indexOf('const ARGS_OBJ');
  const block = confirmBlock(fork, start);
  const run = (args) => new Function('args', 'log', `${block}\nreturn { BUDGET }`)(args, () => {});
  // All claims: 33 sources x 5 claims = 165, so 8 + 36 + 2 x 165 x 3 = 1034 at most, the figure the run's own log line prints.
  const all = run({ question: 'q', depth: 'deep', budget: { maxVerifyClaims: 500 } });
  assert.ok(all.error, 'an all-claims run with no confirmation is refused');
  assert.match(all.error, /at most ~1034 agents/);
  assert.match(all.error, /confirmedMaxAgents/);
  assert.match(all.error, /--workflow-estimate 1034/, 'names the command that prices it');
  assert.match(all.error, /token total/, 'names what the confirmation must state');
  assert.match(all.error, /~284 agents/, 'names the line it is compared with');
  assert.match(all.error, /verify cap/, 'names the other way out');
  assert.match(all.error, /before any agent was started/i);
  assert.match(all.error, /cannot know the claim count[^.]*most it can spend[^.]*usual figure is lower/i, 'says the bound is a ceiling, not the expected size');
  assert.doesNotMatch(all.error, /if every verify slot fills/, 'no second figure equal to the bound');
  // A confirmation below the run's upper bound refuses the same way.
  for (const confirmedMaxAgents of [1033, 284, 0, '1034', 1033.5, null]) {
    const small = run({ question: 'q', depth: 'deep', budget: { maxVerifyClaims: 500 }, confirmedMaxAgents });
    assert.match(small.error || '', /confirmedMaxAgents/, `confirmedMaxAgents ${JSON.stringify(confirmedMaxAgents)} is not enough`);
  }
  // A standard run lifted past the line by a larger verify cap is above it too.
  assert.ok(run({ question: 'q', budget: { maxVerifyClaims: 100 } }).error, 'a large explicit cap is above the line');
});

test('deep-research check: the rebuilt fork proceeds past the confirmation check with a sufficient confirmation, and for a capped run with none (issue #873)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const start = fork.indexOf('const ARGS_OBJ');
  const block = confirmBlock(fork, start);
  const run = (args) => new Function('args', 'log', `${block}\nreturn { BUDGET }`)(args, () => {});
  const all = { question: 'q', depth: 'deep', budget: { maxVerifyClaims: 500 } };
  assert.equal(run({ ...all, confirmedMaxAgents: 1034 }).error, undefined, 'exactly the upper bound is enough');
  assert.equal(run({ ...all, confirmedMaxAgents: 9000 }).BUDGET.maxVerifyClaims, 500, 'a confirmation changes nothing about the run');
  for (const depth of ['light', 'standard', 'deep']) assert.equal(run({ question: 'q', depth }).error, undefined, `${depth} at its default cap needs no confirmation`);
  assert.equal(run({ question: 'q', depth: 'deep', budget: { maxVerifyClaims: 40 } }).error, undefined, 'a deep run at its own ceiling is the line, not above it');
  assert.equal(run({ question: 'q', depth: 'light', budget: { maxVerifyClaims: 500 } }).error, undefined, 'all claims at light is at most 228 agents, under the line');
  assert.equal(run('a plain question string').error, undefined, 'string args run standard');
  assert.equal(run({ question: 'q', confirmedMaxAgents: 3 }).BUDGET.maxVerifyClaims, 15, 'below the line the field is ignored');
});

test('deep-research check: the line comes from the deep preset, so it moves when the preset does (issue #873)', async () => {
  const { fork } = await rebuiltDefaultFork();
  const start = fork.indexOf('const ARGS_OBJ');
  const block = confirmBlock(fork, start);
  const wider = block.replace('maxFetch: 25, fetchOverflow: 8', 'maxFetch: 125, fetchOverflow: 8');
  assert.notEqual(wider, block, 'the deep preset was edited');
  // standard at cap 55: 8 + 36 + 2 x 55 x 3 = 374, above 284 and below the moved line, 8 + 125 + 8 + 240 = 381.
  const args = { question: 'q', depth: 'standard', budget: { maxVerifyClaims: 55 } };
  assert.ok(new Function('args', 'log', `${block}\nreturn { BUDGET }`)(args, () => {}).error, 'above the line as shipped');
  const r = new Function('args', 'log', `${wider}\nreturn { BUDGET }`)({ question: 'q', depth: 'deep' }, () => {});
  assert.equal(r.error, undefined, 'a deep run is never above its own line');
  assert.equal(new Function('args', 'log', `${wider}\nreturn { BUDGET }`)(args, () => {}).error, undefined, 'the same run is below the moved line');
});

test('deep-research check: the depth log states a true upper bound: six angles, every vote retried once, synthesis (issue #873)', async () => {
  const { fork } = await rebuiltDefaultFork();
  const block = confirmBlock(fork, fork.indexOf('const ARGS_OBJ'));
  const bound = (args) => { const logs = []; new Function('args', 'log', `${block}\nreturn {}`)(args, (m) => logs.push(m)); return logs[0]; };
  // 1 scope + 6 search + fetches with their refill + 2 x ceiling x votes verify + 1 synthesis.
  assert.match(bound({ question: 'q', depth: 'light' }), /at most ~76 agents/);
  assert.match(bound({ question: 'q', depth: 'standard' }), /at most ~194 agents/);
  assert.match(bound({ question: 'q', depth: 'deep' }), /at most ~284 agents/);
  assert.match(bound({ question: 'q', depth: 'deep', budget: { maxFetch: 60 } }), /at most ~316 agents/, 'past 36 results there is nothing to refill with');
  // All claims (#1059): at most 5 claims from each maxFetch + fetchOverflow source, so 10, 20 and 33 sources.
  assert.match(bound({ question: 'q', depth: 'light', budget: { maxVerifyClaims: 500 } }), /at most ~228 agents/);
  assert.match(bound({ question: 'q', depth: 'standard', budget: { maxVerifyClaims: 500 } }), /at most ~644 agents/);
  assert.match(bound({ question: 'q', depth: 'deep', budget: { maxVerifyClaims: 500 } }), /at most ~1034 agents/);
  assert.match(bound({ question: 'q', depth: 'deep', budget: { maxVerifyClaims: 100 } }), /at most ~644 agents/, 'under 165 claims the verify cap still binds');
});

test('deep-research check: the verifyNote says an extension above the line needs confirmedMaxAgents (issue #873)', async () => {
  const { verifyNote } = await import(pathToFileURL(DR_CHECK).href);
  const note = verifyNote({ verified: 30, total: 60, angles: 5, votes: 3, deepCeiling: 40 });
  assert.match(note, /confirmedMaxAgents/);
  assert.match(note, /above the confirmation line/);
  assert.match(note, /up to twice that if votes are retried/);
});

test('deep-research check: pickRoundRobin takes one claim per angle in turn, each angle in its own order, up to the cap', async () => {
  const { pickRoundRobin } = await import(pathToFileURL(DR_CHECK).href);
  const claims = [
    { id: 'a1', angle: 'A' }, { id: 'a2', angle: 'A' }, { id: 'b1', angle: 'B' },
    { id: 'a3', angle: 'A' }, { id: 'c1', angle: 'C' }, { id: 'a4', angle: 'A' },
    { id: 'c2', angle: 'C' }, { id: 'c3', angle: 'C' },
  ];
  const pick = (cap) => pickRoundRobin(claims, (c) => c.angle, cap).map((c) => c.id);
  assert.deepEqual(pick(5), ['a1', 'b1', 'c1', 'a2', 'c2']);
  assert.deepEqual(pick(100), ['a1', 'b1', 'c1', 'a2', 'c2', 'a3', 'c3', 'a4'], 'no cap: every claim, none twice');
  assert.deepEqual(pick(0), []);
});

test('deep-research check: pickRoundRobin with cap K is a prefix of the selection with a larger cap, so an extended run keeps its verify calls', async () => {
  const { pickRoundRobin } = await import(pathToFileURL(DR_CHECK).href);
  const claims = Array.from({ length: 40 }, (_, i) => ({ id: i, angle: 'abcde'[(i * 7) % 5] + (i % 3 ? '' : 'x') }));
  const full = pickRoundRobin(claims, (c) => c.angle, 40).map((c) => c.id);
  for (let k = 0; k <= 40; k++) {
    for (const n of [1, 5, 15]) {
      const small = pickRoundRobin(claims, (c) => c.angle, k).map((c) => c.id);
      const big = pickRoundRobin(claims, (c) => c.angle, k + n).map((c) => c.id);
      assert.deepEqual(big.slice(0, small.length), small, `cap ${k} is a prefix of cap ${k + n}`);
    }
  }
  assert.equal(new Set(full).size, 40);
});

const TIER_RANK = { central: 0, supporting: 1, tangential: 2 };
const tierClaims = [
  { id: 'a1', angle: 'A', importance: 'tangential' }, { id: 'a2', angle: 'A', importance: 'central' },
  { id: 'a3', angle: 'A', importance: 'central' }, { id: 'a4', angle: 'A', importance: 'supporting' },
  { id: 'b1', angle: 'B', importance: 'central' }, { id: 'b2', angle: 'B', importance: 'tangential' },
  { id: 'c1', angle: 'C', importance: 'supporting' }, { id: 'c2', angle: 'C', importance: 'supporting' },
  { id: 'c3', angle: 'C', importance: 'central' }, { id: 'd1', angle: 'D', importance: 'supporting' },
].sort((x, y) => TIER_RANK[x.importance] - TIER_RANK[y.importance]);

test('deep-research check: pickRoundRobin with rankOf gives a central claim from one angle the slot ahead of a tangential claim from another', async () => {
  const { pickRoundRobin } = await import(pathToFileURL(DR_CHECK).href);
  const claims = [
    { id: 'b1', angle: 'B', importance: 'tangential' },
    { id: 'a1', angle: 'A', importance: 'central' }, { id: 'a2', angle: 'A', importance: 'central' },
  ];
  const pick = (cap) => pickRoundRobin(claims, (c) => c.angle, cap, (c) => TIER_RANK[c.importance]).map((c) => c.id);
  assert.deepEqual(pick(1), ['a1']);
  assert.deepEqual(pick(2), ['a1', 'a2'], 'both central claims beat the tangential one from the other angle');
  assert.deepEqual(pick(3), ['a1', 'a2', 'b1']);
});

test('deep-research check: pickRoundRobin with rankOf deals each tier round-robin across angles, in the order given', async () => {
  const { pickRoundRobin } = await import(pathToFileURL(DR_CHECK).href);
  const pick = (cap) => pickRoundRobin(tierClaims, (c) => c.angle, cap, (c) => TIER_RANK[c.importance]).map((c) => c.id);
  // central: A has a2 a3, B has b1, C has c3; supporting: A a4, C c1 c2, D d1; tangential: A a1, B b2.
  assert.deepEqual(pick(3), ['a2', 'b1', 'c3'], 'three central claims, one per angle');
  assert.deepEqual(pick(100), ['a2', 'b1', 'c3', 'a3', 'a4', 'c1', 'd1', 'c2', 'a1', 'b2'], 'each tier balanced across angles, none twice');
  assert.deepEqual(pick(0), []);
});

test('deep-research check: pickRoundRobin with rankOf keeps the prefix property across caps, so an extended run keeps its verify calls', async () => {
  const { pickRoundRobin } = await import(pathToFileURL(DR_CHECK).href);
  const pick = (cap) => pickRoundRobin(tierClaims, (c) => c.angle, cap, (c) => TIER_RANK[c.importance]).map((c) => c.id);
  for (let k = 0; k <= tierClaims.length; k++) {
    for (const n of [1, 2, 5]) {
      assert.deepEqual(pick(k + n).slice(0, pick(k).length), pick(k), `cap ${k} is a prefix of cap ${k + n}`);
    }
  }
  assert.equal(new Set(pick(100)).size, tierClaims.length);
  assert.ok(pick(4).every((id) => tierClaims.find((c) => c.id === id).importance === 'central'), 'the four central claims fill the first four slots at every cap up to 4');
});

test('deep-research check: verifyCap lets the preset win for few angles, the per-angle floor win for many, and the ceiling clamp both', async () => {
  const { verifyCap } = await import(pathToFileURL(DR_CHECK).href);
  const standard = { maxVerifyClaims: 15, minPerAngle: 3, maxVerifyCeiling: 25 };
  assert.equal(verifyCap(standard, 2), 15, 'few angles: 3 x 2 = 6 is under the preset 15');
  assert.equal(verifyCap(standard, 6), 18, 'many angles: 3 x 6 = 18 beats the preset');
  assert.equal(verifyCap({ ...standard, minPerAngle: 5 }, 6), 25, 'the ceiling clamps the floor');
  assert.equal(verifyCap({ ...standard, maxVerifyClaims: 40 }, 2), 25, 'the ceiling clamps the preset');
  assert.equal(verifyCap({ ...standard, maxVerifyClaims: 40, maxVerifyCeiling: 40 }, 2), 40, 'a budget override raises the ceiling');
  assert.equal(verifyCap(standard, 0), 15);
});

test('deep-research check: verifyNote names the dropped claims and how to extend the same run', async () => {
  const { verifyNote } = await import(pathToFileURL(DR_CHECK).href);
  const note = verifyNote({ verified: 25, total: 77, angles: 5, votes: 3, deepCeiling: 40 });
  assert.match(note, /^Verified 25 of 77 claims \(5 angles\)\./);
  assert.match(note, /resumeFromRunId set to this run's id/);
  assert.match(note, /the same args as this call/);
  assert.match(note, /every budget field it passed/);
  assert.match(note, /budget\.maxVerifyClaims: 40\b/);
  assert.ok(!/maxVerifyCeiling/.test(note), 'an explicit maxVerifyClaims is enough on its own');
  assert.match(note, /about 46 more agents/, '(40 - 25) x 3 votes + 1 synthesis');
  assert.match(verifyNote({ verified: 40, total: 77, angles: 5, votes: 3, deepCeiling: 40 }), /maxVerifyClaims: 77\b.*about 112 more agents/, 'past the deep ceiling, offer every claim');
  assert.match(verifyNote({ verified: 25, total: 30, angles: 5, votes: 2, deepCeiling: 40 }), /maxVerifyClaims: 30\b.*about 11 more agents/, 'never more than the claims found');
  assert.equal(verifyNote({ verified: 30, total: 30, angles: 5, votes: 3, deepCeiling: 40 }), '', 'nothing dropped, no note');
});

test('deep-research check: the rebuilt depth presets carry the per-angle floor and ceiling, and the estimate uses the ceiling', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const start = fork.indexOf('const ARGS_OBJ');
  const block = fork.slice(start, fork.indexOf('\n', fork.indexOf('log("Depth: ')));
  const run = (args) => {
    const logs = [];
    const r = new Function('args', 'log', `${block}\nreturn { BUDGET }`)(args, (m) => logs.push(m));
    return { ...r, logs };
  };
  const expect = { light: [2, 12], standard: [3, 25], deep: [4, 40] };
  for (const [depth, [floor, ceiling]] of Object.entries(expect)) {
    const r = run({ question: 'q', depth });
    assert.equal(r.BUDGET.minPerAngle, floor, depth);
    assert.equal(r.BUDGET.maxVerifyCeiling, ceiling, depth);
    assert.match(r.logs[0], new RegExp(`ceiling ${ceiling}\\b`), depth);
  }
  // standard: 8 + 36 fetched with refills + 2 x 25 x 3 votes (each retried once) = 194 at the ceiling.
  assert.match(run('q').logs[0], /at most ~194 agents/);
  assert.equal(run({ question: 'q', budget: { maxVerifyCeiling: 50 } }).BUDGET.maxVerifyCeiling, 50);
  // An explicit maxVerifyClaims above the preset ceiling is honored, not clamped.
  assert.equal(run({ question: 'q', budget: { maxVerifyClaims: 40 } }).BUDGET.maxVerifyCeiling, 40);
  assert.equal(run({ question: 'q', budget: { maxVerifyClaims: 10 } }).BUDGET.maxVerifyCeiling, 25, 'a lower request leaves the ceiling');
  assert.equal(run({ question: 'q', depth: 'deep' }).BUDGET.maxVerifyCeiling, 40, 'no request, no change');
  assert.match(run({ question: 'q', budget: { minPerAngle: -1 } }).error, /minPerAngle/);
  assert.match(fork, /verifyNote: VERIFY_NOTE/);
  assert.equal((fork.match(/VERIFY_NOTE \? \{ verifyNote: VERIFY_NOTE \}/g) || []).length, 3, 'every result after verify carries the note');
});

test('deep-research check: --rebuild selects verify claims tier by tier, round-robin across angles inside a tier, not the global top-N', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--rebuild=${out}`]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const fork = readFileSync(out, 'utf8');
  assert.ok(!fork.includes('.slice(0, MAX_VERIFY_CLAIMS)'), 'global top-N slice still present');
  assert.match(fork, /function pickRoundRobin\(/);
  // Run the rebuilt selection block on synthetic sources: angle A holds most
  // central claims, so a global top-N would give it every slot; the old
  // angle-only deal gave angle B's tangential claim a slot ahead of central ones.
  const start = fork.indexOf('function pickRoundRobin(');
  const end = fork.indexOf('\n', fork.indexOf('log(VERIFY_NOTE)'));
  const block = fork.slice(start, end);
  const allSources = [
    { angle: 'A', claims: [{ id: 'a1', importance: 'central', sourceQuality: 'primary' }, { id: 'a2', importance: 'central', sourceQuality: 'primary' }] },
    { angle: 'A', claims: [{ id: 'a3', importance: 'central', sourceQuality: 'secondary' }] },
    { angle: 'B', claims: [{ id: 'b1', importance: 'tangential', sourceQuality: 'blog' }, { id: 'b2', importance: 'supporting', sourceQuality: 'blog' }] },
    { angle: 'C', claims: [{ id: 'c1', importance: 'supporting', sourceQuality: 'forum' }, { id: 'c2', importance: 'central', sourceQuality: 'forum' }] },
  ];
  const select = (budget) => {
    const logs = [];
    const r = new Function('allSources', 'BUDGET', 'MAX_VERIFY_CLAIMS', 'VOTES_PER_CLAIM', 'DEPTH_PRESETS', 'log', `
      const allClaims = allSources.flatMap(s => s.claims)
      const impRank = { central: 0, supporting: 1, tangential: 2 }
      const qualRank = { primary: 0, secondary: 1, blog: 2, forum: 3, unreliable: 4 }
      ${block}
      return { rankedClaims, VERIFY_NOTE }`)(allSources, budget, budget.maxVerifyClaims, 3, { deep: { maxVerifyCeiling: 40 } }, (m) => logs.push(m));
    return { ids: r.rankedClaims.map((c) => c.id), note: r.VERIFY_NOTE, logs };
  };
  // minPerAngle 1 x 3 angles is below maxVerifyClaims 4, so the cap is 4: the
  // central tier (a1 a2 a3 c2) is dealt across angles A and C, and B's
  // supporting and tangential claims wait.
  const four = select({ maxVerifyClaims: 4, minPerAngle: 1, maxVerifyCeiling: 10 });
  assert.deepEqual(four.ids, ['a1', 'c2', 'a2', 'a3']);
  assert.match(four.note, /^Verified 4 of 7 claims \(3 angles\)\./);
  assert.ok(four.logs.includes(four.note), 'the dropped-claims note is logged');
  // The supporting tier follows, round-robin across B and C, then the tangential.
  assert.deepEqual(select({ maxVerifyClaims: 6, minPerAngle: 0, maxVerifyCeiling: 10 }).ids, ['a1', 'c2', 'a2', 'a3', 'b2', 'c1']);
  // The selection at a smaller cap is a prefix of the selection at a larger one.
  const full = select({ maxVerifyClaims: 7, minPerAngle: 0, maxVerifyCeiling: 10 }).ids;
  assert.deepEqual(full, ['a1', 'c2', 'a2', 'a3', 'b2', 'c1', 'b1']);
  for (let n = 0; n <= 7; n++) {
    assert.deepEqual(select({ maxVerifyClaims: n, minPerAngle: 0, maxVerifyCeiling: 10 }).ids, full.slice(0, n), `cap ${n}`);
  }
  // minPerAngle 3 x 3 angles lifts the cap to 9: every claim, no note.
  const all = select({ maxVerifyClaims: 4, minPerAngle: 3, maxVerifyCeiling: 10 });
  assert.equal(all.ids.length, 7);
  assert.equal(all.note, '');
});

/**
 * A stubbed agent() for a whole run: angle A has two primary pages and a
 * secondary one, angle B one primary page. calls records what the resume
 * cache compares, each prompt and its options.
 */
const PAGES = {
  'A/1': ['primary', ['central', 'supporting', 'central', 'central']],
  'A/2': ['primary', ['central', 'central']],
  'A/3': ['secondary', ['central']],
  'B/1': ['primary', ['central', 'central']],
};
function pagedAgent({ refuted = false, report = { summary: 's' } } = {}) {
  const calls = [];
  const agent = async (prompt, opts) => {
    calls.push([prompt, opts]);
    if (opts.label === 'scope') return { angles: [{ label: 'A' }, { label: 'B' }] };
    if (opts.phase === 'Search') return { results: Object.keys(PAGES).filter((url) => url.startsWith(prompt)).map((url) => ({ url, title: url, relevance: 'high' })) };
    if (opts.phase === 'Fetch') {
      const [sourceQuality, ranks] = PAGES[prompt];
      return { sourceQuality, claims: ranks.map((importance, i) => ({ claim: `${prompt}:${i + 1}`, quote: `quote ${prompt}:${i + 1}`, importance })) };
    }
    if (opts.phase === 'Verify') return { refuted, basis: refuted ? 'unsupported' : 'supported', sourceChecked: true, evidence: 'e', confidence: 'high' };
    return report;
  };
  return { agent, calls };
}
/** The claims a run checked, in the order their verifiers started. */
const checkedIn = (calls) => [...new Set(calls.filter(([, o]) => o.phase === 'Verify').map(([prompt]) => prompt.split('#')[0]))];

test('deep-research check: a run spreads an angle\'s checks over its pages before a second claim from one, at every cap a prefix of the larger (issue #1010)', async () => {
  const { fork } = await rebuiltDefaultFork();
  const checkedAt = async (maxVerifyClaims) => {
    const { agent, calls } = pagedAgent();
    const out = await runFork(fork, { question: 'q', budget: { maxVerifyClaims, minPerAngle: 0 } }, agent);
    assert.equal(out.error, undefined);
    return checkedIn(calls);
  };
  const all = await checkedAt(9);
  // Position counts only claims of the same importance, so A/1's third claim is its second central one. Quality still
  // outranks position: the secondary page waits for every claim of the primary ones.
  assert.deepEqual(all, ['A/1:1', 'B/1:1', 'A/2:1', 'B/1:2', 'A/1:3', 'A/2:2', 'A/1:4', 'A/3:1', 'A/1:2']);
  for (let cap = 1; cap < 9; cap++) assert.deepEqual(await checkedAt(cap), all.slice(0, cap), `cap ${cap}`);
});

test('deep-research check: args.claims adds the checked and unchecked claims to all three results after verify, and nothing else (issue #1008)', async () => {
  const { fork } = await rebuiltDefaultFork();
  const args = { question: 'q', budget: { maxVerifyClaims: 4, minPerAngle: 0 } };
  const confirmed = ['A/1:1', 'B/1:1', 'A/2:1', 'B/1:2'].map((id) => ({ claim: `web(${id})`, source: `web(${id.slice(0, 3)})`, quote: `web(quote ${id})`, vote: '3-0' }));
  const unchecked = [['A/1:2', 'supporting'], ['A/1:3', 'central'], ['A/1:4', 'central'], ['A/2:2', 'central'], ['A/3:1', 'central']]
    .map(([id, importance]) => ({ claim: `web(${id})`, source: `web(${id.slice(0, 3)})`, angle: 'A', importance }));
  const results = [
    ['final', {}, confirmed],
    ['synthesis failed', { report: null }, confirmed],
    ['none confirmed', { refuted: true }, []],
  ];
  for (const [name, stub, expected] of results) {
    const run = async (extra) => {
      const { agent, calls } = pagedAgent(stub);
      return { out: await runFork(fork, { ...args, ...extra }, agent), calls };
    };
    const [absent, off, on] = [await run({}), await run({ claims: false }), await run({ claims: true })];
    assert.ok(!('claims' in absent.out), `${name}: absent by default`);
    assert.deepEqual(off.out, absent.out, `${name}: false is the default`);
    const { claims, ...rest } = on.out;
    assert.deepEqual(rest, absent.out, `${name}: every other field as without it`);
    assert.deepEqual(claims?.confirmed.toSorted((a, b) => a.claim.localeCompare(b.claim)), expected.toSorted((a, b) => a.claim.localeCompare(b.claim)), `${name}: confirmed`);
    assert.deepEqual(claims?.unchecked.toSorted((a, b) => a.claim.localeCompare(b.claim)), unchecked, `${name}: unchecked`);
    if (name === 'synthesis failed') assert.deepEqual(claims.confirmed, rest.confirmed, 'the same shape as the field this result already carries');
    assert.deepEqual(on.calls, absent.calls, `${name}: the same prompts and options in the same order, so a resume takes every agent from the cache`);
  }
  const { agent } = pagedAgent();
  const full = await runFork(fork, { question: 'q', claims: true }, agent);
  assert.equal(full.claims.confirmed.length, 9);
  assert.deepEqual(full.claims.unchecked, [], 'nothing is unchecked when the cap holds every claim');
});

test('deep-research check: a non-boolean args.claims returns an error before any agent starts (issue #1008)', async () => {
  const { fork } = await rebuiltDefaultFork();
  for (const claims of ['true', 1, null, {}]) {
    const { agent, calls } = pagedAgent();
    const out = await runFork(fork, { question: 'q', claims }, agent);
    assert.match(String(out.error), /^args\.claims must be true or false, got /, JSON.stringify(claims));
    assert.equal(calls.length, 0);
  }
});

test('deep-research check: --rebuild refuses when the verify selection no longer matches exactly once', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ selection: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /rankedClaims/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

test('deep-research check: --rebuild refuses when the result anchors for the verify note no longer match', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ note: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /stats: \{ angles/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

test('deep-research check: --rebuild separates "does the source say it" from "how much does it weigh" (issue #295)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.ok(!fork.includes('low-quality source for strong claim'), 'native refute-on-quality wording still present');
  assert.ok(!fork.includes('Is the source quality sufficient'), 'native quality checklist item still present');
  assert.ok(!fork.includes('Default to refuted=true if uncertain.'), 'native default-refute line still present');
  assert.match(fork, /required: \["refuted", "basis", "sourceChecked", "evidence", "confidence"\]/);
  assert.match(fork, /basis: \{ enum: \["supported", "weak-source", "unsupported", "contradicted", "outdated"\] \}/);
  assert.match(fork, /basis=weak-source/);
  assert.match(fork, /Never refute a claim only because its source is opinion/);
  assert.match(fork, /issue #295/);
  assert.match(fork, /function tierNote\(/);
  assert.match(fork, /const TIER_NOTE = tierNote\(voted\)/);
  assert.equal((fork.match(/TIER_NOTE \? \{ tierNote: TIER_NOTE \}/g) || []).length, 3, 'every result after verify carries the tier note');
  assert.match(fork, /Weak source: " \+ c\.weakVotes/);
  assert.match(fork, /report it as what it is/);
});

test('deep-research check: --rebuild refuses when the source-tier anchors no longer match (issue #295)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ tiers: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /anchor not found/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

test('deep-research check: the rebuilt tally rescues a claim refuted only on source weakness, and nothing else (issue #295)', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--rebuild=${out}`]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const fork = readFileSync(out, 'utf8');
  const start = fork.indexOf('const valid = verdicts.filter(Boolean)');
  const retLine = fork.indexOf('return { ...claim', start);
  const block = fork.slice(start, fork.indexOf('\n', retLine));
  const tally = (basisList) => new Function('verdicts', 'claim', 'VOTES_PER_CLAIM', 'REFUTATIONS_REQUIRED', 'log', 'quotedLabel', block)(
    basisList.map((basis) => ({ refuted: basis !== 'supported', basis, evidence: 'e', confidence: 'high' })),
    { claim: 'c', noLookupVotes: 0 }, 3, 2, () => {}, String);
  const weak = tally(['weak-source', 'weak-source', 'weak-source']);
  assert.equal(weak.survives, true, 'a 0-3 vote of weak-source refutes survives');
  assert.equal(weak.isRefuted, false);
  assert.equal(weak.refutedVotes, 0);
  assert.equal(weak.weakVotes, 3);
  assert.equal(weak.tierOnlyVotes, 3);
  assert.equal(weak.rescued, true);
  const content = tally(['unsupported', 'unsupported', 'weak-source']);
  assert.equal(content.isRefuted, true, 'a content refute still kills');
  assert.equal(content.survives, false);
  assert.equal(content.rescued, false);
  const contradicted = tally(['contradicted', 'contradicted', 'contradicted']);
  assert.equal(contradicted.isRefuted, true, 'a contradicted refute is not overridden');
  assert.equal(contradicted.refutedVotes, 3);
  assert.equal(contradicted.tierOnlyVotes, 0);
  const mixed = tally(['unsupported', 'weak-source', 'supported']);
  assert.equal(mixed.survives, true);
  assert.equal(mixed.refutedVotes, 1, 'only the content refute counts');
  assert.equal(mixed.rescued, true, 'the weak-source vote alone would have made quorum');
});

const AsyncFunction = (async () => {}).constructor;

test('deep-research check: the rebuilt search stage starts fetches in one fixed order, whatever order the searches finish in (issue #665)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.ok(!fork.includes('await pipeline('), 'the no-barrier pipeline is still present');
  const start = fork.indexOf('const seen = new Map()');
  const block = fork.slice(start, fork.indexOf('\n', fork.indexOf('const allSources = ')));
  // A shares a URL with B, B shares one with C, D's search returns nothing,
  // and the fetch budget runs out on C, so dedup, attribution, the budget and
  // the null skip all turn on which angle is handled first.
  const results = {
    A: [{ url: 'https://a.example/1', title: 'a1', relevance: 'high' }, { url: 'https://shared.example/x', title: 'x', relevance: 'medium' }],
    B: [{ url: 'https://shared.example/x/', title: 'x', relevance: 'high' }, { url: 'https://b.example/1', title: 'b1', relevance: 'low' }],
    C: [{ url: 'https://c.example/1', title: 'c1', relevance: 'high' }, { url: 'https://b.example/1', title: 'b1', relevance: 'high' }],
    D: null,
  };
  const run = async (finishOrder) => {
    const calls = [];
    const agent = (prompt, opts) => {
      calls.push(opts.label);
      if (opts.phase === 'Search') {
        return new Promise((done) => setTimeout(() => done(results[prompt] && { results: results[prompt] }), 5 * finishOrder.indexOf(prompt)));
      }
      return new Promise((done) => setTimeout(() => done({ sourceQuality: 'primary', claims: [{ claim: prompt }] }), 1));
    };
    const parallel = (thunks) => Promise.all(thunks.map((t) => t()));
    // The runtime's pipeline: each item runs through the stages on its own,
    // a null result skipping the rest, with no barrier between items.
    const pipeline = (items, ...stages) => Promise.all(items.map((item) => stages.reduce((p, stage) => p.then((v) => (v == null ? null : stage(v))), Promise.resolve(item))));
    const normURL = (u) => String(u).toLowerCase().replace(/\/$/, '');
    const out = await new AsyncFunction('scope', 'agent', 'parallel', 'pipeline', 'log', 'normURL', 'stripLabelChars', 'MAX_FETCH', 'BUDGET', 'MODELS', 'EFFORTS', 'AGENT_TYPE', 'SEARCH_PROMPT', 'FETCH_PROMPT', 'SEARCH_SCHEMA', 'EXTRACT_SCHEMA', 'budget', `
      ${block}
      return { allSources, dupes, budgetDropped }`)(
      { angles: ['A', 'B', 'C', 'D'].map((label) => ({ label })) }, agent, parallel, pipeline, () => {}, normURL, String, 3, { fetchOverflow: 0 }, {}, {}, '',
      (angle) => angle.label, (source, angle) => angle + ' ' + source.url, {}, {}, { remaining: () => Infinity });
    return {
      fetches: calls.filter((l) => l.startsWith('fetch:')),
      sources: out.allSources.map((s) => s.angle + ' ' + s.url),
      dupes: out.dupes.map((d) => d.angle + ' ' + d.url + ' dupOf ' + d.dupOf.angle),
      dropped: out.budgetDropped.map((d) => d.angle + ' ' + d.url),
    };
  };
  const inOrder = await run(['A', 'B', 'C', 'D']);
  // Slots are dealt one result per angle per round (issue #716), so B's
  // high-relevance shared URL is taken in round one, before A's medium copy.
  assert.deepEqual(inOrder.fetches, ['fetch:https://a.example/1', 'fetch:https://shared.example/x/', 'fetch:https://c.example/1']);
  assert.deepEqual(inOrder.sources, ['A https://a.example/1', 'B https://shared.example/x/', 'C https://c.example/1']);
  assert.deepEqual(inOrder.dupes, ['A https://shared.example/x dupOf B']);
  assert.deepEqual(inOrder.dropped, ['B https://b.example/1', 'C https://b.example/1']);
  for (const order of [['D', 'C', 'B', 'A'], ['C', 'A', 'D', 'B'], ['B', 'D', 'A', 'C']]) {
    assert.deepEqual(await run(order), inOrder, `searches finishing ${order.join('')} must give the same fetch calls, in the same order`);
  }
});

test('deep-research check: --rebuild refuses, naming the patch, when the search stage anchors no longer match (issue #665)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ fetchOrder: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /fetch order \(#665\)/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

/**
 * Runs the rebuilt search-to-fetch stage over `searches` (angle label to its
 * results, null for a failed search) at the given fetch budget, and reports
 * the fetch calls in start order, the dupes and budget drops, the log lines,
 * and the stats the fork's final result would carry. Every fetch returns one
 * claim unless `empty(url)` names how it comes back empty: 'none' (no claims),
 * 'null' (a skipped or dead agent) or 'throw'. `remaining` is what the
 * runtime's token budget has left.
 */
async function runFetchDeal(searches, { maxFetch, fetchOverflow }, { empty = () => undefined, remaining = Infinity } = {}) {
  const { fork } = await rebuiltDefaultFork();
  const start = fork.indexOf('const seen = new Map()');
  const block = fork.slice(start, fork.indexOf('\n', fork.indexOf('const allSources = ')));
  const statsStart = fork.lastIndexOf('  stats: {\n');
  const stats = fork.slice(statsStart, fork.indexOf('\n  },', statsStart) + '\n  },'.length);
  const noClaims = fork.match(/stats: \{ angles: .*claims: 0, .*\}/)[0];
  const fetches = [];
  const logs = [];
  const agent = async (prompt, opts) => {
    if (opts.phase === 'Search') return searches[prompt] && { results: searches[prompt] };
    const url = opts.label.slice('fetch:'.length);
    fetches.push(url);
    const how = empty(url);
    if (how === 'throw') throw new Error('fetch agent failed');
    if (how === 'null') return null;
    return { sourceQuality: 'primary', claims: how === 'none' ? [] : [{ claim: url }] };
  };
  const parallel = (thunks) => Promise.all(thunks.map((t) => t()));
  const normURL = (u) => String(u).toLowerCase().replace(/\/$/, '');
  const out = await new AsyncFunction('scope', 'agent', 'parallel', 'log', 'normURL', 'stripLabelChars', 'MAX_FETCH', 'BUDGET', 'MODELS', 'EFFORTS', 'AGENT_TYPE', 'SEARCH_PROMPT', 'FETCH_PROMPT', 'SEARCH_SCHEMA', 'EXTRACT_SCHEMA', 'budget', `
    ${block}
    const NO_LOOKUP = {}, voted = [], VOTES_PER_CLAIM = 3
    return { allSources, dupes, budgetDropped, noClaimsStats: ({ ${noClaims} }).stats, ${stats} }`)(
    { angles: Object.keys(searches).map((label) => ({ label })) }, agent, parallel, (line) => logs.push(line), normURL, String, maxFetch, { fetchOverflow }, {}, {}, '',
    (angle) => angle.label, (source, angle) => angle + ' ' + source.url, {}, {}, { remaining: () => remaining });
  return { fetches, logs, sources: out.allSources, dupes: out.dupes, dropped: out.budgetDropped, stats: out.stats, noClaimsStats: out.noClaimsStats, fetchedPerAngle: out.stats.fetchedPerAngle };
}

const fiveAngles = (relevance) => Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map((a) => [a, [1, 2, 3, 4].map((n) => ({ url: `https://${a.toLowerCase()}.example/${n}`, title: a + n, relevance }))]));

test('deep-research check: the rebuilt fetch stage deals slots round-robin, so every angle is read at light depth (issue #716)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.equal(fork.split('\n    fetchedPerAngle,\n').length, 2, 'the final stats carry the per-angle fetch counts, once');
  assert.equal((fork.match(/slotsRefilled: refill\.length/g) || []).length, 4, 'every result with stats says how many slots were refilled');
  const run = await runFetchDeal(fiveAngles('medium'), { maxFetch: 8, fetchOverflow: 2 });
  assert.deepEqual(run.fetchedPerAngle, { A: 2, B: 2, C: 2, D: 1, E: 1 }, 'five angles of four results, eight slots: every angle gets a fetch');
  assert.equal(run.fetches.length, 8);
  assert.equal(run.dropped.length, 12);
  assert.deepEqual(run.fetches.slice(0, 6), ['a/1', 'b/1', 'c/1', 'd/1', 'e/1', 'a/2'].map((p) => `https://${p.replace('/', '.example/')}`), 'calls start in deal order, one result per angle per round');
});

test('deep-research check: the rebuilt fetch stage keeps high-relevance overflow bounded by fetchOverflow (issue #716)', async () => {
  const run = await runFetchDeal(fiveAngles('high'), { maxFetch: 8, fetchOverflow: 2 });
  assert.equal(run.fetches.length, 10, 'eight slots plus two overflow, then every further result is dropped');
  assert.equal(run.dropped.length, 10);
  assert.deepEqual(run.fetchedPerAngle, { A: 2, B: 2, C: 2, D: 2, E: 2 });
});

test('deep-research check: the rebuilt fetch stage lets a duplicate URL cost an angle no turn (issue #716)', async () => {
  const run = await runFetchDeal({
    A: [{ url: 'https://x.example/shared', title: 's', relevance: 'high' }, { url: 'https://a.example/2', title: 'a2', relevance: 'medium' }],
    B: [{ url: 'https://x.example/shared/', title: 's', relevance: 'high' }, { url: 'https://b.example/1', title: 'b1', relevance: 'medium' }],
  }, { maxFetch: 2, fetchOverflow: 0 });
  assert.equal(run.dupes.length, 1);
  assert.deepEqual(run.fetchedPerAngle, { A: 1, B: 1 }, 'B draws its next result in the turn its first one was a duplicate');
  assert.deepEqual(run.fetches, ['https://x.example/shared', 'https://b.example/1']);
});

test('deep-research check: the rebuilt fetch stage names an angle with results and no fetch, and counts it as zero (issue #716)', async () => {
  const run = await runFetchDeal({
    A: [{ url: 'https://a.example/1', title: 'a1', relevance: 'medium' }],
    B: [{ url: 'https://b.example/1', title: 'b1', relevance: 'medium' }],
    C: null,
    D: [],
  }, { maxFetch: 1, fetchOverflow: 0 });
  assert.deepEqual(run.fetchedPerAngle, { A: 1, B: 0, C: 0, D: 0 });
  assert.ok(run.logs.some((l) => /^B: 1 results, none fetched/.test(l)), run.logs.join('\n'));
  assert.ok(!run.logs.some((l) => /^D: .*none fetched/.test(l)), 'an angle with no results is not reported as unread');
});

test('deep-research check: with no overflow, fetches at one maxFetch are a prefix of the fetches at a larger one (issue #716)', async () => {
  const small = await runFetchDeal(fiveAngles('medium'), { maxFetch: 4, fetchOverflow: 0 });
  const large = await runFetchDeal(fiveAngles('medium'), { maxFetch: 9, fetchOverflow: 0 });
  assert.equal(small.fetches.length, 4);
  assert.deepEqual(large.fetches.slice(0, 4), small.fetches);
});

test('deep-research check: --rebuild refuses, naming the patch, when the fetch deal anchors no longer match (issue #716)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ dealAnchor: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /fetch deal \(#716\)/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

// Issue #971: a fetch that comes back with no claims is replaced, once, from
// the results the budget dropped.

/** `angles` as labels to result counts, every result at one relevance, as searches. */
const searchesOf = (counts, relevance = 'medium') => Object.fromEntries(Object.entries(counts).map(([a, n]) => [a, Array.from({ length: n }, (_, i) => ({ url: `${a}/${i + 1}`, title: a + (i + 1), relevance }))]));
const emptyAt = (urls, how = 'none') => (url) => (urls.includes(url) ? how : undefined);

test('deep-research check: the rebuilt fetch stage fetches an unread result for an empty fetch, from the angle that lost the source (issue #971)', async () => {
  for (const how of ['none', 'null', 'throw']) {
    const run = await runFetchDeal(searchesOf({ A: 2, B: 2, C: 2 }), { maxFetch: 3, fetchOverflow: 0 }, { empty: emptyAt(['B/1'], how) });
    assert.deepEqual(run.fetches, ['A/1', 'B/1', 'C/1', 'B/2'], `${how}: B's spare, not the first one dropped`);
    assert.equal(run.stats.slotsRefilled, 1, how);
    assert.equal(run.stats.budgetDropped, 2, `${how}: the refilled URL is no longer counted as dropped`);
    assert.deepEqual(run.fetchedPerAngle, { A: 1, B: 2, C: 1 }, how);
    assert.equal(run.sources.length, how === 'null' ? 3 : 4, `${how}: the refilled source reaches the claim pool`);
    assert.equal(run.logs.filter((l) => /^Refill: /.test(l)).length, 1, how);
    assert.ok(run.logs.includes('Refill: 1 fetches came back empty; fetching 1 unused results in one extra round (B)'), run.logs.join('\n'));
  }
});

test('deep-research check: the rebuilt refill takes another angle\'s result when the angle that lost has none (issue #971)', async () => {
  const run = await runFetchDeal(searchesOf({ A: 3, B: 1, C: 3 }), { maxFetch: 3, fetchOverflow: 0 }, { empty: emptyAt(['B/1', 'C/1']) });
  assert.deepEqual(run.fetches.slice(3), ['C/2', 'C/3'], 'C replaces its own, then B\'s slot goes to C, which lost a source, ahead of A');
  assert.deepEqual(run.fetchedPerAngle, { A: 1, B: 1, C: 3 });
  assert.equal(run.stats.slotsRefilled, 2);
});

test('deep-research check: the rebuilt refill is one round, never more than the fetches that came back empty (issue #971)', async () => {
  const few = await runFetchDeal(searchesOf({ A: 2, B: 2, C: 2 }), { maxFetch: 4, fetchOverflow: 0 }, { empty: () => 'none' });
  assert.equal(few.fetches.length, 6, 'four empty, two spares, and the empty spares are not replaced');
  assert.equal(few.stats.slotsRefilled, 2);
  assert.equal(few.stats.budgetDropped, 0);
  const many = await runFetchDeal(fiveAngles('medium'), { maxFetch: 8, fetchOverflow: 2 }, { empty: () => 'none' });
  assert.equal(many.fetches.length, 16, 'eight empty, eight refilled, no third round');
  assert.equal(many.stats.slotsRefilled, 8);
  assert.equal(many.stats.budgetDropped, 4);
  assert.equal(new Set(many.fetches).size, 16, 'no URL is fetched twice');
});

test('deep-research check: the rebuilt fetch stage adds no agent with no empty fetch, no spare, or a spent token budget (issue #971)', async () => {
  const cases = [
    ['no empty fetch', searchesOf({ A: 2, B: 2, C: 2 }), 3, {}, ['A/1', 'B/1', 'C/1'], 3],
    ['no spare', searchesOf({ A: 1, B: 1 }), 3, { empty: () => 'none' }, ['A/1', 'B/1'], 0],
    ['token budget spent', searchesOf({ A: 2, B: 2 }), 2, { empty: () => 'throw', remaining: 0 }, ['A/1', 'B/1'], 2],
  ];
  for (const [name, searches, maxFetch, opts, fetches, dropped] of cases) {
    const run = await runFetchDeal(searches, { maxFetch, fetchOverflow: 0 }, opts);
    assert.deepEqual(run.fetches, fetches, name);
    assert.equal(run.stats.slotsRefilled, 0, name);
    assert.equal(run.stats.budgetDropped, dropped, name);
    assert.ok(!run.logs.some((l) => /^Refill: /.test(l)), name);
  }
});

test('deep-research check: the rebuilt refill never fetches a URL twice, and a refilled URL leaves budgetDropped (issue #971)', async () => {
  const result = (url, relevance) => ({ url, title: url, relevance });
  // B drops the shared URL, then C takes it as high-relevance overflow.
  const fetched = await runFetchDeal({ A: [result('a', 'high')], B: [result('s', 'medium'), result('b', 'low')], C: [result('s', 'high')] }, { maxFetch: 1, fetchOverflow: 1 }, { empty: emptyAt(['a']) });
  assert.deepEqual(fetched.fetches, ['a', 's', 'b'], 's is already fetched, so B refills with b');
  assert.deepEqual(fetched.dropped, [], 'the copy of s that B dropped was read for C (#986)');
  // The same with nothing to refill: a page that was read is not counted as dropped.
  const full = await runFetchDeal({ A: [result('a', 'high')], B: [result('s', 'medium'), result('b', 'low')], C: [result('s', 'high')] }, { maxFetch: 1, fetchOverflow: 1 });
  assert.deepEqual(full.fetches, ['a', 's']);
  assert.deepEqual(full.dropped.map((d) => d.url), ['b']);
  assert.deepEqual(full.dupes.map((d) => d.angle + ' ' + d.url + ' dupOf ' + d.dupOf.angle), ['B s dupOf C']);
  assert.equal(full.stats.slotsRefilled, 0);
  // Two angles drop the same URL: one refill takes it, and neither copy stays dropped.
  const twice = await runFetchDeal({ A: [result('a', 'high')], B: [result('s', 'medium'), result('b', 'low')], C: [result('s/', 'medium'), result('c', 'low')] }, { maxFetch: 1, fetchOverflow: 0 }, { empty: emptyAt(['a']) });
  assert.deepEqual(twice.fetches, ['a', 's']);
  assert.deepEqual(twice.dropped.map((d) => d.url).sort(), ['b', 'c']);
  assert.deepEqual(twice.dupes.map((d) => d.angle + ' ' + d.url + ' dupOf ' + d.dupOf.angle), ['C s/ dupOf B']);
});

test('deep-research check: the rebuilt agent bound covers the worst-case refill at every preset (issue #971)', async () => {
  const { fork } = await rebuiltDefaultFork();
  const block = confirmBlock(fork, fork.indexOf('const ARGS_OBJ'));
  // The most a search can return: six angles of six results, all high relevance.
  const worst = searchesOf({ A: 6, B: 6, C: 6, D: 6, E: 6, F: 6 }, 'high');
  // preset: the fetches it can start over both rounds, and its verify agents at the ceiling.
  const presets = { light: [20, 2 * 12 * 2], standard: [36, 2 * 25 * 3], deep: [36, 2 * 40 * 3] };
  for (const [depth, [fetches, verify]] of Object.entries(presets)) {
    const logs = [];
    const { BUDGET } = new Function('args', 'log', `${block}\nreturn { BUDGET }`)({ question: 'q', depth }, (m) => logs.push(m));
    const run = await runFetchDeal(worst, BUDGET, { empty: () => 'none' });
    assert.equal(run.fetches.length, fetches, depth);
    assert.match(logs[0], new RegExp(`at most ~${1 + 6 + fetches + verify + 1} agents`), depth);
  }
});

test('deep-research check: --rebuild refuses, naming the patch, when the refill anchors no longer match (issue #971)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ emptyReturn: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /fetch refill \(#971\)/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

// Issue #981: fetchedPerAngle counts results dealt, so a finished run also
// says how many of each angle's pages gave a claim.

test('deep-research check: the rebuilt stats read 0 for an angle with no page that gave a claim, however its fetches failed (issue #981)', async () => {
  const searches = { ...searchesOf({ A: 2, B: 3, C: 2 }), D: null };
  for (const how of ['none', 'null', 'throw']) {
    const run = await runFetchDeal(searches, { maxFetch: 4, fetchOverflow: 0 }, { empty: (url) => (url.startsWith('B/') ? how : undefined) });
    assert.deepEqual(run.fetchedPerAngle, { A: 2, B: 2, C: 1, D: 0 }, `${how}: B was dealt a result and a refill`);
    assert.deepEqual(run.stats.sourcesWithClaimsPerAngle, { A: 2, B: 0, C: 1, D: 0 }, how);
    const none = await runFetchDeal(searches, { maxFetch: 4, fetchOverflow: 0 }, { empty: () => how });
    assert.deepEqual(none.noClaimsStats.sourcesWithClaimsPerAngle, { A: 0, B: 0, C: 0, D: 0 }, `${how}: the no-claims result carries it too`);
  }
});

test('deep-research check: a healthy run makes the same agent calls and stats, with every dealt page counted (issue #981)', async () => {
  const run = await runFetchDeal(searchesOf({ A: 2, B: 2 }), { maxFetch: 3, fetchOverflow: 0 });
  assert.deepEqual(run.fetches, ['A/1', 'B/1', 'A/2']);
  const { sourcesWithClaimsPerAngle, agentCalls, noLookupVotesFirstPass, noLookupVotesAfterRetry, ...rest } = run.stats;
  assert.deepEqual(rest, { budgetDropped: 1, fetchedPerAngle: { A: 2, B: 1 }, slotsRefilled: 0 });
  assert.deepEqual(sourcesWithClaimsPerAngle, { A: 2, B: 1 });
});

test('deep-research check: a refilled page counts for the angle it was drawn for, on every result with stats (issue #981)', async () => {
  const run = await runFetchDeal(searchesOf({ A: 1, B: 3 }), { maxFetch: 2, fetchOverflow: 0 }, { empty: emptyAt(['A/1']) });
  assert.deepEqual(run.fetches, ['A/1', 'B/1', 'B/2']);
  assert.deepEqual(run.stats.sourcesWithClaimsPerAngle, { A: 0, B: 2 });
  const { fork } = await rebuiltDefaultFork();
  assert.equal((fork.match(/slotsRefilled: refill\.length, sourcesWithClaimsPerAngle\b/g) || []).length, 4);
});

test('deep-research check: the rebuilt verify stage reruns each no-lookup vote once, after the first pass, and never counts one (issue #666)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(fork, /required: \["refuted", "basis", "sourceChecked", "evidence", "confidence"\]/);
  assert.match(fork, /sourceChecked: \{ type: "boolean" \}/);
  assert.match(fork, /sourceChecked=false: that is honest and expected/);
  assert.equal((fork.match(/noLookupVotesFirstPass: NO_LOOKUP\.firstPass, noLookupVotesAfterRetry: NO_LOOKUP\.afterRetry/g) || []).length, 3, 'every result after verify reports the no-lookup counts');
  assert.match(fork, /const toUnverified = c => \(\{ .*reason: /);
  const start = fork.indexOf('phase("Verify")');
  const block = fork.slice(start, fork.indexOf('\n', fork.indexOf('const unverified = ')));
  // Per claim, per voter: [refuted, sourceChecked] on the first pass, then on
  // the retry. c1 is clean; c2's voter 1 looks something up on the retry. In
  // c3, c4 and c5 one voter never looks anything up: two looked-up confirms
  // decide c3 and two looked-up refutes decide c4 whatever that vote would
  // have said, while c5's 1-1 split could go either way.
  const plan = {
    c1: [[false, true], [false, true], [false, true]],
    c2: [[false, true], [false, false, false, true], [false, true]],
    c3: [[false, false, false, false], [false, true], [false, true]],
    c4: [[true, true], [true, true], [false, false, false, false]],
    c5: [[false, true], [true, true], [false, false, false, false]],
  };
  const calls = [];
  const agent = (prompt, opts) => {
    calls.push(opts.label);
    const [id, v] = prompt.split('#');
    const p = plan[id][Number(v)];
    const retry = / retry:/.test(opts.label);
    const [refuted, sourceChecked] = retry ? p.slice(2) : p;
    // First-pass votes finish in reverse claim order, so the retry order cannot be following completion.
    return new Promise((done) => setTimeout(() => done({ refuted, basis: refuted ? 'unsupported' : 'supported', sourceChecked, evidence: 'e', confidence: 'high' }), retry ? 1 : 10 - Number(id.slice(1))));
  };
  const out = await new AsyncFunction('rankedClaims', 'agent', 'parallel', 'phase', 'log', 'quotedLabel', 'VERIFY_PROMPT', 'VERDICT_SCHEMA', 'MODELS', 'EFFORTS', 'AGENT_TYPE', 'VOTES_PER_CLAIM', 'REFUTATIONS_REQUIRED', `
    ${block}
    return { voted, confirmed, killed, unverified, NO_LOOKUP }`)(
    Object.keys(plan).map((claim) => ({ claim })), agent, (thunks) => Promise.all(thunks.map((t) => t())), () => {}, () => {},
    (s) => s, (claim, v) => claim.claim + '#' + v, {}, {}, {}, '', 3, 2);
  assert.deepEqual(calls.slice(0, 15), Object.keys(plan).flatMap((id) => [0, 1, 2].map((v) => 'v' + v + ':' + id)), 'first pass in claim then voter order');
  assert.deepEqual(calls.slice(15), ['v1 retry:c2', 'v0 retry:c3', 'v2 retry:c4', 'v2 retry:c5'], 'one retry per no-lookup vote, after the first pass, in claim then voter order');
  assert.deepEqual(out.NO_LOOKUP, { firstPass: 4, afterRetry: 3 });
  const byId = Object.fromEntries(out.voted.map((c) => [c.claim, c]));
  assert.equal(byId.c1.survives, true);
  assert.equal(byId.c1.noLookupVotes, 0);
  assert.equal(byId.c2.survives, true, 'a vote that looked something up on its retry counts');
  assert.equal(byId.c2.verdicts.length, 3);
  assert.equal(byId.c3.survives, true, 'two looked-up confirms decide the claim whatever the no-lookup vote would have said');
  assert.equal(byId.c3.noLookupVotes, 1, 'a decided claim keeps its no-lookup count');
  assert.equal(byId.c3.verdicts.length, 2, 'the no-lookup vote is not counted');
  assert.equal(byId.c3.erroredVotes, 0, 'a no-lookup vote is not reported as an errored one');
  assert.equal(byId.c4.isRefuted, true, 'two looked-up refutes decide the claim whatever the no-lookup vote would have said');
  assert.equal(byId.c4.noLookupVotes, 1);
  assert.equal(byId.c5.survives, false, 'a 1-1 split with a vote missing its lookup is not confirmed');
  assert.equal(byId.c5.isRefuted, false, 'nor refuted');
  assert.equal(byId.c5.noLookupVotes, 1);
  assert.deepEqual(out.unverified.map((c) => c.claim), ['c5']);
  assert.deepEqual(out.confirmed.map((c) => c.claim), ['c1', 'c2', 'c3']);
  assert.deepEqual(out.killed.map((c) => c.claim), ['c4']);
});

test('deep-research check: the rebuilt synthesis prompt tells no-lookup claims from infrastructure failures, and agentCalls counts the retries (issue #666)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(fork, /agentCalls: .*\(voted\.length \* VOTES_PER_CLAIM\) \+ NO_LOOKUP\.firstPass \+ 1,/);
  const start = fork.indexOf('const noLookupReason = ');
  const block = fork.slice(start, fork.indexOf('\n', fork.indexOf('  : ""', fork.indexOf('const unverifiedBlock'))));
  const unverifiedBlock = (unverified) => new Function('unverified', 'webText', 'VOTES_PER_CLAIM', `
    ${block}
    return unverifiedBlock`)(unverified, String, 3);
  const claim = (id, o) => ({ claim: id, sourceUrl: 'https://' + id + '.example', verdicts: [], erroredVotes: 0, noLookupVotes: 0, noLookupRetryErrored: 0, ...o });
  const text = unverifiedBlock([claim('errored', { erroredVotes: 2 }), claim('nolook', { noLookupVotes: 1 })]);
  assert.match(text, /errored \(https:\/\/errored\.example, 2\/3 votes errored\)/, 'an infrastructure failure still reads as one');
  assert.match(text, /nolook \(https:\/\/nolook\.example, 1 vote\(s\) made no web lookup, even when rerun\)/, 'a no-lookup claim carries its reason');
  assert.match(text, /1 claim\(s\) could not be verified due to infrastructure errors and 1 because a verifier made no web lookup, even when rerun\./);
  const infraOnly = unverifiedBlock([claim('errored', { erroredVotes: 3 })]);
  assert.match(infraOnly, /1 claim\(s\) could not be verified due to infrastructure errors\.$/, 'with no no-lookup claim the caveat reads as before');
  const mixed = unverifiedBlock([claim('both', { erroredVotes: 1, noLookupVotes: 1 }), claim('retryerr', { noLookupVotes: 1, noLookupRetryErrored: 1 })]);
  assert.match(mixed, /both \(https:\/\/both\.example, 1\/3 votes errored; 1 vote\(s\) made no web lookup, even when rerun\)/, 'a claim with both causes shows both');
  assert.match(mixed, /retryerr \(https:\/\/retryerr\.example, 1 vote\(s\) made no web lookup and errored when rerun\)/, 'a rerun that errored says so');
  const summaryStart = fork.indexOf('const summaryOf = ');
  const summaryBlock = fork.slice(start, fork.indexOf('\n}', summaryStart) + 2);
  const summaryOf = (killed, unverified) => new Function('killed', 'unverified', 'webText', 'VOTES_PER_CLAIM', `
    ${summaryBlock}
    return summaryOf()`)(killed, unverified, String, 3);
  const none = summaryOf([], [claim('errored', { erroredVotes: 3 }), claim('nolook', { noLookupVotes: 1 })]);
  assert.match(none, /all 2 claims went unverified, 1 because verifier agents failed \(likely rate-limiting or API errors\) and 1 because a verifier made no web lookup, even when rerun\./, 'nothing confirmed: the summary splits the causes');
  assert.ok(!/This is an infrastructure failure/.test(none), 'the summary does not blame infrastructure for every unverified claim');
  const someKilled = summaryOf([claim('k')], [claim('nolook', { noLookupVotes: 1 })]);
  assert.match(someKilled, /1 could not be verified \(1 because a verifier made no web lookup, even when rerun\)\. No claims survived/);
  assert.ok(!/agents failed/.test(someKilled), 'a no-lookup claim alone is not reported as an agent failure');
});

/** Run the rebuilt verify stage on a plan: per claim, one code per voter. C confirms and R refutes with a lookup, E errors, N makes no lookup (and again on its retry), NC makes no lookup then confirms on its retry, NE makes no lookup then its retry errors. */
async function runVerifyStage(fork, plan, votes, required) {
  const start = fork.indexOf('phase("Verify")');
  const block = fork.slice(start, fork.indexOf('\n', fork.indexOf('const unverified = ')));
  const verdict = (code) => (code === 'E' ? null : { refuted: code === 'R', basis: code === 'R' ? 'unsupported' : 'supported', sourceChecked: code !== 'N', evidence: 'e', confidence: 'high' });
  const agent = (prompt, opts) => {
    const [id, v] = prompt.split('#');
    const code = plan[id][Number(v)];
    return Promise.resolve(verdict(/ retry:/.test(opts.label) ? (code[1] ?? code[0]) : code[0]));
  };
  const logs = [];
  const out = await new AsyncFunction('rankedClaims', 'agent', 'parallel', 'phase', 'log', 'quotedLabel', 'VERIFY_PROMPT', 'VERDICT_SCHEMA', 'MODELS', 'EFFORTS', 'AGENT_TYPE', 'VOTES_PER_CLAIM', 'REFUTATIONS_REQUIRED', `
    ${block}
    return { voted }`)(
    Object.keys(plan).map((claim) => ({ claim })), agent, (thunks) => Promise.all(thunks.map((t) => t())), () => {}, (m) => logs.push(m),
    (s) => s, (claim, v) => claim.claim + '#' + v, {}, {}, {}, '', votes, required);
  return { byId: Object.fromEntries(out.voted.map((c) => [c.claim, c])), logs };
}

test('deep-research check: the rebuilt quorum counts each vote missing its lookup as a vote of either sign, at every depth (issue #666)', async () => {
  const { res, fork } = await rebuiltDefaultFork();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const light = await runVerifyStage(fork, { c: ['C', 'N'] }, 2, 2);
  assert.equal(light.byId.c.survives, true, 'light, C + N: a refute in the missing vote would still leave one refute of two required');
  const standard = await runVerifyStage(fork, { c: ['C', 'E', 'N'], split: ['C', 'R', 'NE'] }, 3, 2);
  assert.equal(standard.byId.c.survives, true, 'standard, C + errored + N: settled');
  assert.equal(standard.byId.c.erroredVotes, 1);
  assert.equal(standard.byId.c.noLookupVotes, 1);
  assert.ok(standard.logs.some((l) => l.startsWith('c: 1-0 (1 errored) (1 no lookup)')), 'the per-claim log line names the no-lookup vote: ' + standard.logs.join(' | '));
  assert.equal(standard.byId.split.survives, false, 'standard, C + R + N: unsettled');
  assert.equal(standard.byId.split.isRefuted, false);
  assert.equal(standard.byId.split.noLookupRetryErrored, 1, 'a rerun that errored is counted as such');
  const one = await runVerifyStage(fork, { c: ['C', 'C', 'N'] }, 3, 1);
  assert.equal(one.byId.c.survives, false, 'one refute required, C C + N: the missing vote could refute, so not confirmed');
  assert.equal(one.byId.c.isRefuted, false, 'nor refuted');
  const all = await runVerifyStage(fork, { c: ['C', 'C', 'N'] }, 3, 3);
  assert.equal(all.byId.c.survives, true, 'three of three required, C C + N: settled');
});

test('deep-research check: --rebuild refuses, naming the patch, when the verify stage anchors no longer match (issue #666)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ lookup: false }));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /rebuild refused/);
  assert.match(res.stdout, /verify lookup \(#666\)/);
  assert.ok(!existsSync(out), 'no partial fork written');
});

test('deep-research check: tierNote reports the split, and is empty when no tier label was used (issue #295)', async () => {
  const { tierNote } = await import(pathToFileURL(DR_CHECK).href);
  const claim = (o) => ({ survives: false, isRefuted: false, weakVotes: 0, rescued: false, ...o });
  assert.equal(tierNote([claim({ survives: true }), claim({ isRefuted: true })]), '', 'no weak-source label, no note');
  const note = tierNote([
    claim({ isRefuted: true }),
    claim({ survives: true, weakVotes: 2, rescued: true }),
    claim({ survives: true, weakVotes: 1 }),
    claim({ survives: true }),
  ]);
  assert.match(note, /1 claims? refuted on content/);
  assert.match(note, /2 claims? kept with a weak-source label/);
  assert.match(note, /1 of those would have been refuted on source weakness alone/);
});

test('deep-research check: the fork and the --install message say to copy the fork into the scratchpad first', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const out = join(dir, 'fork.js');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--install=${out}`]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /scratchpad/);
  const whenToUse = readFileSync(out, 'utf8').match(/whenToUse: '([^']*)'/)[1];
  assert.match(whenToUse, /scratchpad/);
  assert.ok(!/Run by scriptPath\./.test(whenToUse), 'whenToUse still says to run the stable path directly');
  assert.match(res.stdout, /confirmedMaxAgents/, 'the install message shows the confirmation field for an above-line run (#873)');
  assert.match(whenToUse, /confirmedMaxAgents/);
  assert.match(whenToUse, /house-rules:run-deep-research skill before any launch/, 'the list entry sends a session to the skill that holds the launch steps');
  assert.match(res.stdout, /args: \{question, depth, budget\?, confirmedMaxAgents\?\}/, 'the template carries budget, which an all-claims run needs');
});

test('deep-research check: a binary without the bundled script exits 1, not 0', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, '// nothing here');
  const res = runDrCheck([`--binary=${bin}`]);
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /not found in binary/);
});

// Claude Code 2.1.341 stores the bundled script only as UTF-16LE (#663). These
// buffers are synthetic: a fake body between junk bytes, in one encoding or none.
function junkAround(inner) {
  return Buffer.concat([Buffer.from('\x00junk before\x00'), inner, Buffer.from('\x00junk after\x00')]);
}

test('deep-research check: a body stored only as UTF-16LE is found (#663)', async () => {
  const mod = await import(pathToFileURL(DR_CHECK).href);
  const body = fakeNativeBody();
  const found = mod.extractNativeBody(junkAround(Buffer.from(body, 'utf16le')));
  assert.ok(found, 'a UTF-16LE-only buffer must yield a body');
  assert.equal(found, mod.extractNativeBody(junkAround(Buffer.from(body))), 'both stored forms of one text must extract the same body');
  assert.ok(found.startsWith('// deep-research:') && found.endsWith('\n}'), 'the body runs from its start marker through its closing brace');
});

test('deep-research check: a body stored only as UTF-8 is still found (negative control, #663)', async () => {
  const mod = await import(pathToFileURL(DR_CHECK).href);
  const found = mod.extractNativeBody(junkAround(Buffer.from(fakeNativeBody())));
  assert.ok(found && found.startsWith('// deep-research:') && found.endsWith('\n}'));
});

test('deep-research check: a buffer holding the body in neither encoding yields null (#663)', async () => {
  const mod = await import(pathToFileURL(DR_CHECK).href);
  assert.equal(mod.extractNativeBody(junkAround(Buffer.from('// nothing here', 'utf16le'))), null);
  assert.equal(mod.extractNativeBody(junkAround(Buffer.from('// nothing here'))), null);
});

test('deep-research check: a UTF-16LE-only binary reports unchanged and rebuilds the fork (#663)', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = join(dir, '2.1.999');
  writeFileSync(bin, junkAround(Buffer.from(body, 'utf16le')));
  const out = join(dir, 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--rebuild=${out}`]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /unchanged/);
  assert.match(readFileSync(out, 'utf8'), /model: MODELS\.scope/);
});

test('deep-research check: running from a directory whose path contains a space does not crash (ENOENT regression)', async () => {
  const dir = mktemp('house dr with space-');
  assert.match(dir, / /, 'fixture sanity: the temp dir must actually contain a space');
  const copy = join(dir, 'check-deep-research-upstream.mjs');
  copyFileSync(DR_CHECK, copy);
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const res = spawnSync(process.execPath, [copy, `--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, '--json'], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_BINARY: '' },
  });
  assert.ok(!/ENOENT/.test(res.stderr), `unexpected ENOENT crash:\n${res.stderr}`);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const j = JSON.parse(res.stdout);
  assert.match(j.verdict, /unchanged/);
});

test('deep-research check: --binary pointing at a missing path exits 3 and names the path, never silently falling back', () => {
  const missing = '/definitely/not/a/real/deep-research-fixture-path';
  const res = runDrCheck([`--binary=${missing}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /invalid --binary/);
  assert.ok(res.stdout.includes(missing), res.stdout);
});

test('deep-research check: --binary pointing at a directory exits 3 and names the path', () => {
  const dir = mktemp('house-dr-dir-');
  const res = runDrCheck([`--binary=${dir}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.ok(res.stdout.includes(dir), res.stdout);
});

test('deep-research check: --rebuild refuses to overwrite an existing file without --force', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const out = join(dir, 'existing-fork.js');
  writeFileSync(out, 'PRIOR CONTENT');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--rebuild=${out}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.match(res.stdout, /--force/);
  assert.equal(readFileSync(out, 'utf8'), 'PRIOR CONTENT', 'existing file must be left untouched');
});

test('deep-research check: --rebuild overwrites an existing file when --force is passed', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const out = join(dir, 'existing-fork.js');
  writeFileSync(out, 'PRIOR CONTENT');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--rebuild=${out}`, '--force']);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const fork = readFileSync(out, 'utf8');
  assert.notEqual(fork, 'PRIOR CONTENT');
  assert.match(fork, /name: 'deep-research-pinned'/);
});

test('deep-research check: --rebuild creates missing parent directories', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const out = join(dir, 'nested', 'deeper', 'deep-research-pinned.js');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--rebuild=${out}`]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.ok(existsSync(out), 'rebuild must create the missing parent directory');
});

function runDrCheckHome(args, home) {
  return spawnSync(process.execPath, [DR_CHECK, ...args], { encoding: 'utf8', env: { ...process.env, CLAUDE_BINARY: '', HOME: home, USERPROFILE: home } });
}

test('deep-research check: --install writes the fork to ~/.claude/workflows/deep-research-tiered.js', async () => {
  const dir = mktemp('house-dr-');
  const home = mktemp('house-dr-home-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const res = runDrCheckHome([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, '--install'], home);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const target = join(home, '.claude', 'workflows', 'deep-research-tiered.js');
  assert.match(readFileSync(target, 'utf8'), /name: 'deep-research-pinned'/);
});

test('deep-research check: --install writes under CLAUDE_CONFIG_DIR when it is set (#375)', async () => {
  const dir = mktemp('house-dr-');
  const home = mktemp('house-dr-home-');
  const cfg = mktemp('house-dr-cfg-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const res = spawnSync(process.execPath, [DR_CHECK, `--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, '--install'], {
    encoding: 'utf8', env: { ...process.env, CLAUDE_BINARY: '', HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: cfg },
  });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(readFileSync(join(cfg, 'workflows', 'deep-research-tiered.js'), 'utf8'), /name: 'deep-research-pinned'/);
  assert.ok(!existsSync(join(home, '.claude', 'workflows', 'deep-research-tiered.js')), 'nothing lands under ~/.claude');
});

test('deep-research check: --install writes the build marker house doctor reads (#367)', async () => {
  const dir = mktemp('house-dr-');
  const out = join(dir, 'fork.js');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--install=${out}`]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const text = readFileSync(out, 'utf8');
  const m = /^\/\/ house-fork-build: ([0-9a-f]{12}) ([0-9a-f]{12})\n/m.exec(text);
  assert.ok(m, 'the fork carries a build marker line');
  const sha12 = (b) => createHash('sha256').update(b).digest('hex').slice(0, 12);
  assert.equal(m[1], sha12(readFileSync(DR_CHECK)), 'the id is the hash of this script');
  assert.equal(m[2], sha12(text.replace(m[0], '')), 'the hash covers the whole fork with the marker line removed');
});

test('deep-research check: --install overwrites an existing file without --force', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const out = join(dir, 'fork.js');
  writeFileSync(out, 'PRIOR CONTENT');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--install=${out}`]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(readFileSync(out, 'utf8'), /name: 'deep-research-pinned'/);
});

test('deep-research check: --install together with --rebuild exits 3 and writes nothing', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const a = join(dir, 'a.js');
  const b = join(dir, 'b.js');
  const res = runDrCheck([`--binary=${bin}`, `--baseline=${await unescapedShaOf(body)}`, `--install=${a}`, `--rebuild=${b}`]);
  assert.equal(res.status, 3, res.stdout + res.stderr);
  assert.ok(!existsSync(a) && !existsSync(b), 'neither file may be written');
});

test('deep-research check: an empty --install= or --rebuild= path exits 3 instead of silently skipping the write', async () => {
  const dir = mktemp('house-dr-');
  const body = fakeNativeBody();
  const bin = fakeBinary(dir, body);
  const sha = await unescapedShaOf(body);
  for (const flag of ['--install=', '--rebuild=']) {
    const res = runDrCheck([`--binary=${bin}`, `--baseline=${sha}`, flag]);
    assert.equal(res.status, 3, `${flag}: ${res.stdout}${res.stderr}`);
    assert.match(res.stderr, /need a path/);
  }
});

test('deep-research check: --install on a drifted body installs, then exits 1 naming the installed path', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody());
  const out = join(dir, 'fork.js');
  const res = runDrCheck([`--binary=${bin}`, '--baseline=0000000000000000000000000000000000000000000000000000000000000000', `--install=${out}`]);
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.ok(existsSync(out));
  assert.ok(res.stdout.includes(out), res.stdout);
});

test('deep-research check: --install does not install on SUNSET (exit 2)', () => {
  const dir = mktemp('house-dr-');
  const bin = fakeBinary(dir, fakeNativeBody({ scope: '{ label: "scope", schema: SCOPE_SCHEMA, model: "opus" }' }));
  const out = join(dir, 'fork.js');
  const res = runDrCheck([`--binary=${bin}`, `--install=${out}`]);
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.ok(!existsSync(out), 'a sunset must not install the fork');
});
