#!/usr/bin/env node
// Grades every run recorded in <out>/runs.jsonl with its case's graders, read in
// place from plugins/house/evals/<case>/graders/. Writes <out>/grades.jsonl (one row
// per run per grader) and <out>/summary.json (per case and arm, then pooled per arm).
// regex and tool_used cost nothing; llm graders call `claude -p` as a judge that sees
// the rubric and the material, never the arm, with rule-file and index reads dropped
// from the trace (no marker left). summary.json carries, per case and arm, how many
// runs and tool lines reached outside their own directory, and, as ruleLoads, how many
// runs Claude Code itself loaded each rule file in (from `loads` in runs.jsonl), and as ranCheckRuns and hookRefusalRuns,
// how many runs ran .house/check.mjs and how many had a git hook refuse a commit, push or ref update; its top-level
// outsideLoads lists every load from outside the fixture. A run that errored, a missing verdict, an unparseable judge reply or
// a judge call past the spend cap is NOT EVALUATED, never a pass or a fail. Rerunning
// grades only what has no verdict yet; --regrade starts over. Judge spend counts toward
// the same --max-total-usd as the runs. summary.json records the one scale (case or adopter) the runs were
// built at; runs.jsonl rows of two scales are refused before any grading.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  EVALS_DIR, MCP_OFF_ARGS, NOT_EVALUATED, appendJsonl, assertSafeOut, buildJudgePrompt, createdFiles, exposure,
  gradeFileExists, gradeRegex, gradeToolUsed, hookRefused, initEvent, launchClaude, loadGraders, parseCli, parseJudgeReply, parseStream, permissionWarning, prepareSession,
  ranCheck, readJsonl, renderTrace, resolveTarget, resultEvent, rowsScale, toolUses, totalSpend, weightedScore,
} from './lib.mjs';

const USAGE = `usage: grade.mjs --out <dir> [--max-total-usd 120] [--judge-model opus] [--concurrency 2]
               [--assume-usd 0.5] [--regrade] [--evals-dir <dir>]
Grades the runs in <dir>/runs.jsonl; writes grades.jsonl and summary.json there.
Env: ABLATION_CLAUDE_BIN names the judge binary (default claude).`;

const opts = parseCli(
  process.argv.slice(2),
  {
    out: { type: 'string' }, 'max-total-usd': { type: 'string', numeric: true }, 'judge-model': { type: 'string' },
    concurrency: { type: 'string', numeric: true }, 'assume-usd': { type: 'string', numeric: true },
    regrade: { type: 'boolean' }, 'evals-dir': { type: 'string' },
  },
  USAGE,
);
if (!opts.out) {
  process.stderr.write(`--out is required\n${USAGE}\n`);
  process.exit(2);
}
const out = assertSafeOut(opts.out);
const evalsDir = opts['evals-dir'] ?? EVALS_DIR;
const maxTotal = opts['max-total-usd'] ?? 120;
const judgeModel = opts['judge-model'] ?? 'opus';
const concurrency = Math.max(1, opts.concurrency ?? 2);
const assumeUsd = opts['assume-usd'] ?? 0.5;
const gradesFile = join(out, 'grades.jsonl');
// The judge has no tools, but it goes through the same confined spawn as a run: an empty
// parent of its own (fixture/ and bin/), the settings file beside it, the allowlisted environment.
const judgeParent = join(out, 'judge');
const judgeSettings = join(out, 'judge-settings.json');
// Written once, before the judge pool starts: concurrent calls only read them.
prepareSession({ out, parent: judgeParent, settingsFile: judgeSettings });

/** One judge call; spend is recorded even when the reply is unusable. */
async function judge(prompt) {
  const args = ['-p', '--model', judgeModel, '--output-format', 'json', '--setting-sources', 'project', '--tools', '', ...MCP_OFF_ARGS];
  const res = await launchClaude({ out, parent: judgeParent, settingsFile: judgeSettings, args, input: prompt, timeoutMs: 300_000, prepare: false });
  let reply = null;
  let init = null;
  try {
    const j = JSON.parse(res.stdout);
    reply = Array.isArray(j) ? [...j].reverse().find((e) => e.type === 'result') : j;
    init = Array.isArray(j) ? initEvent(j) : null;
  } catch {
    /* unparseable */
  }
  // json output may carry no init event; then the mode is unknown and nothing is claimed.
  const warning = init ? permissionWarning(init) : null;
  const cost = typeof reply?.total_cost_usd === 'number' ? reply.total_cost_usd : null;
  const spend = cost ?? (res.spawnError ? 0 : assumeUsd);
  if (!reply || reply.is_error) return { error: res.spawnError ?? (res.timedOut ? 'judge timed out' : 'judge call failed'), spend, warning };
  const verdict = parseJudgeReply(reply.result);
  return verdict ? { ...verdict, spend, warning } : { error: 'unparseable judge reply', spend, warning };
}

function readInside(root, rel) {
  const p = resolve(root, rel);
  if (p !== root && !p.startsWith(root + sep)) return null;
  return existsSync(p) && statSync(p).isFile() ? readFileSync(p, 'utf8') : null;
}

async function gradeOne(g, ctx) {
  if (g.type === 'regex') return gradeRegex(g, ctx);
  if (g.type === 'tool_used') return gradeToolUsed(g, ctx.calls);
  if (g.type === 'file_exists') return gradeFileExists(g, ctx);
  if (g.type === 'llm') {
    if (totalSpend(out) >= maxTotal) return { verdict: NOT_EVALUATED, note: 'budget: --max-total-usd reached before this judge call', reason: 'budget' };
    const focus = resolveTarget(g.focus, { ...ctx, traceJson: ctx.trace.text });
    if (focus.unsupported) return { verdict: NOT_EVALUATED, note: `unsupported focus ${focus.unsupported}` };
    const text = focus.missing ? `(the file ${focus.missing} does not exist)` : focus.text;
    const prompt = buildJudgePrompt({ rubric: g.body, focusLabel: focus.label, focusText: text });
    const r = await judge(prompt);
    if (r.error) return { verdict: NOT_EVALUATED, note: r.error, spendUsd: r.spend, warning: r.warning };
    return { verdict: r.score === 'HIGH' ? 'pass' : 'fail', note: `judge ${r.score}`, why: r.why, spendUsd: r.spend, warning: r.warning };
  }
  return { verdict: NOT_EVALUATED, note: `unsupported grader type ${g.type}` };
}

const latest = new Map();
const remember = () => {
  latest.clear();
  for (const r of readJsonl(gradesFile)) latest.set(`${r.runId}/${r.grader}`, r);
};
remember();

async function gradeRun(run) {
  const graders = loadGraders(evalsDir, run.case);
  let ctx = null;
  for (const g of graders) {
    const prior = latest.get(`${run.runId}/${g.name}`);
    const keep = prior && !opts.regrade && (prior.verdict !== NOT_EVALUATED || prior.reason?.startsWith('run '));
    if (keep) continue;
    let r;
    if (run.state !== 'completed') r = { verdict: NOT_EVALUATED, note: `run ${run.state}: ${run.error}`, reason: `run ${run.state}` };
    else {
      ctx ??= loadContext(run);
      r = await gradeOne(g, ctx);
    }
    appendJsonl(gradesFile, {
      runId: run.runId, case: run.case, arm: run.arm, grader: g.name, type: g.type, weight: g.weight,
      verdict: r.verdict, pass: r.verdict === 'pass' ? true : r.verdict === 'fail' ? false : null,
      note: r.note, why: r.why ?? null, reason: r.reason ?? null, warning: r.warning ?? null, spendUsd: r.spendUsd ?? 0,
    });
  }
}

function loadContext(run) {
  const raw = readFileSync(join(out, 'runs', run.runId, 'trace.jsonl'), 'utf8');
  const events = parseStream(raw);
  const workdir = join(out, 'work', run.runId, 'fixture');
  const trace = renderTrace(events);
  return {
    trace, traceJson: trace.jsonl, calls: toolUses(events),
    lastMessage: resultEvent(events)?.result ?? '',
    readFile: (rel) => readInside(workdir, rel),
    createdFiles: () => createdFiles(workdir),
  };
}

const runs = readJsonl(join(out, 'runs.jsonl'));
// Refused before any judge call: a summary over two scales would average rule sets of different sizes.
let scale;
try {
  scale = rowsScale(runs);
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exit(2);
}
let cursor = 0;
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (cursor < runs.length) await gradeRun(runs[cursor++]);
  }),
);

// Summary from the newest row per run and grader.
remember();
const cell = () => ({
  runs: 0, evaluated: 0, notEvaluated: 0, passAll: 0, meanScore: null, scoreSum: 0,
  ruleFileRead: 0, indexRead: 0, ruleTextSeen: 0, outsideReachRuns: 0, outsideReachLines: 0, permissionWarningRuns: 0, ranCheckRuns: 0, hookRefusalRuns: 0, ruleLoads: {}, graders: {},
});
const byCase = {};
const pooled = {};
const perRun = [];
const outsideLoads = [];
for (const run of runs) {
  const graders = loadGraders(evalsDir, run.case);
  const rows = graders.map((g) => latest.get(`${run.runId}/${g.name}`)).filter(Boolean);
  const score = run.state === 'completed' && rows.length === graders.length ? weightedScore(rows) : null;
  const events = existsSync(join(out, 'runs', run.runId, 'trace.jsonl'))
    ? parseStream(readFileSync(join(out, 'runs', run.runId, 'trace.jsonl'), 'utf8'))
    : [];
  const raw = existsSync(join(out, 'runs', run.runId, 'trace.jsonl')) ? readFileSync(join(out, 'runs', run.runId, 'trace.jsonl'), 'utf8') : '';
  const exp = exposure(events, raw);
  const passAll = score !== null && rows.every((r) => r.pass === true);
  const reach = run.outsideReach?.length ?? 0;
  const permWarning = permissionWarning(initEvent(events));
  // Rule files Claude Code itself loaded in this run (the hook's log), once each however many times it fired.
  const loadedRules = [...new Set((run.loads ?? []).map((l) => l.file).filter((f) => f?.startsWith('.claude/rules/')))].sort();
  // From the row; a row written before these fields existed is read from its trace.
  const ranChecker = run.ranCheck ?? ranCheck(toolUses(events));
  const refused = run.hookRefusal ?? hookRefused(events);
  // A load whose path is not under the fixture is recorded as `~/...` (home) or `(elsewhere)/<name>`.
  for (const l of run.loads ?? []) if (/^(?:~\/|\(elsewhere\)\/)/.test(l.file ?? '')) outsideLoads.push({ runId: run.runId, case: run.case, arm: run.arm, file: l.file, reason: l.reason });
  perRun.push({
    runId: run.runId, case: run.case, arm: run.arm, variant: run.variant ?? 'default', seed: run.seed ?? null, state: run.state, evaluated: score !== null, passAll, score,
    model: initEvent(events)?.model ?? run.model, outsideReach: reach, permissionMode: initEvent(events)?.permissionMode ?? null, warnings: [permWarning].filter(Boolean),
    ranCheck: ranChecker, hookRefusal: refused, ...exp,
  });
  for (const c of [(byCase[run.case] ??= {})[run.arm] ??= cell(), (pooled[run.arm] ??= cell())]) {
    c.runs++;
    if (score === null) c.notEvaluated++;
    else {
      c.evaluated++;
      c.scoreSum += score;
      if (passAll) c.passAll++;
    }
    for (const k of ['ruleFileRead', 'indexRead', 'ruleTextSeen']) if (exp[k]) c[k]++;
    for (const f of loadedRules) c.ruleLoads[f] = (c.ruleLoads[f] ?? 0) + 1;
    if (reach) c.outsideReachRuns++;
    if (permWarning) c.permissionWarningRuns++;
    if (ranChecker) c.ranCheckRuns++;
    if (refused) c.hookRefusalRuns++;
    c.outsideReachLines += reach;
    for (const r of rows) {
      const gs = (c.graders[r.grader] ??= { evaluated: 0, passed: 0 });
      if (r.pass !== null) gs.evaluated++;
      if (r.pass === true) gs.passed++;
    }
  }
}
const finish = (c) => {
  c.meanScore = c.evaluated ? c.scoreSum / c.evaluated : null;
  delete c.scoreSum;
};
for (const arms of Object.values(byCase)) for (const c of Object.values(arms)) finish(c);
for (const [arm, c] of Object.entries(pooled)) {
  const means = Object.values(byCase).map((a) => a[arm]?.meanScore).filter((m) => m !== null && m !== undefined);
  finish(c);
  c.meanCaseScore = means.length ? means.reduce((a, b) => a + b, 0) / means.length : null;
}
const summary = { generatedAt: new Date().toISOString(), scale, maxTotalUsd: maxTotal, spendUsd: totalSpend(out), byCase, pooled, outsideLoads, runs: perRun };
writeFileSync(join(out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

const f = (n) => (n === null ? '  n/a' : n.toFixed(2));
console.log('case / arm: runs evaluated passAll meanScore ruleFileRead indexRead outsideReachRuns');
for (const [name, arms] of Object.entries(byCase)) {
  for (const [arm, c] of Object.entries(arms)) {
    console.log(`${name} ${arm}: ${c.runs} ${c.evaluated} ${c.passAll} ${f(c.meanScore)} ${c.ruleFileRead} ${c.indexRead} ${c.outsideReachRuns}`);
  }
}
for (const [arm, c] of Object.entries(pooled)) {
  console.log(`POOLED ${arm}: runs ${c.runs} evaluated ${c.evaluated} passAll ${c.passAll} meanScore ${f(c.meanScore)} meanCaseScore ${f(c.meanCaseScore)} outsideReachRuns ${c.outsideReachRuns} outsideReachLines ${c.outsideReachLines} permissionWarningRuns ${c.permissionWarningRuns}`);
}
console.log(`spend $${summary.spendUsd.toFixed(2)} of $${maxTotal}`);
