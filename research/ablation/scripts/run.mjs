#!/usr/bin/env node
// Runs the three-arm ablation: for each case x arm x run, copies the arm's template
// to <out>/work/<runId>/fixture/ and runs one headless `claude -p` there with the
// project's rules loading natively. The session is confined: no bypass flag, dontAsk
// with a tool allowlist, a generated settings file at <out>/runs/<runId>/settings.json
// (file tools and sandbox closed to everything but the run's own parent, which holds
// only fixture/ and the bin/ git wrapper), and an allowlisted environment. Order is shuffled across
// arms; runIds are random and do not encode the arm. Each run writes
// <out>/runs/<runId>/trace.jsonl (the raw stream) and one line to <out>/runs.jsonl,
// with the variant, an outsideReach list of every tool line that named a path
// beyond the run's own parent, and `loads`, what Claude Code loaded (an InstructionsLoaded
// hook in the generated settings writes one file per event to <out>/runs/<runId>/loads/), the shuffle `seed`, whether
// a tool call ran .house/check.mjs (`ranCheck`) and whether a git hook refused a commit, push or ref update
// (`hookRefusal`), and `webCalls` and `webReached`, the web tool calls in the session or a subagent and how many got content
// back (a leak past the confinement; the settings deny the web tools). A run that errors or times out is recorded as
// NOT EVALUATED, never as a pass or a fail. Launching stops once recorded spend
// reaches --max-total-usd (runs already in flight finish, so the total can pass the
// cap by up to --concurrency runs). Rerunning the same command resumes: it launches
// only the runs still missing. The binary is `claude`, or ABLATION_CLAUDE_BIN.
import { randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ARMS, BUILT_ARMS, CASES_DIR, DEFAULT_SCALE, SCALES, VARIANTS, appendJsonl, assertNativeLoadOut, claudeBin, confinementArgs, confinementSettings, confinedEnv, homeDir, initEvent,
  hookRefused, isBuiltInPlugin, launchClaude, listCases, loadCase, outsideReach, parseCli, parseStream, permissionWarning, ranCheck, readJsonl, readLoads, resultEvent, sessionArgs, shuffle, taskFile,
  templatesScale, toolUses, totalSpend, webCalls,
} from './lib.mjs';

const USAGE = `usage: run.mjs --out <dir> [--cases a,b|all] [--arms absent,index,full[,pointer][,digest][,short][,short-digest][,list][,short-list]] [--runs 5] [--model opus]
               [--concurrency 2] [--max-total-usd 120] [--assume-usd 2] [--seed N] [--retry-errors]
               [--variant default|unprompted] [--scale case|adopter] [--cases-dir <dir>] [--templates <dir>] [--dry-run]
<dir> must be outside any git repo and your home directory, and hold templates from build-fixtures.mjs. It must also be
outside Claude Code's temp root (/tmp/claude-<uid>), where no CLAUDE.md or rule file loads natively.
--variant unprompted runs task-unprompted.md, the task without the clause that asks for the
repo's conventions. One <dir> holds one variant; use a separate --out for the other.
--scale names the scale build-fixtures.mjs built the templates at (default case: only the case's own modules; adopter: the
ten modules a typical adopter enables). It is refused if the templates were built at the other scale. It is recorded on
every run row, and one <dir> holds one scale.
Run one out root at a time: a session is denied read and write on every other entry beside <dir>
as of launch, so a second out root next to it is not reachable, and a late-made one is not covered.
--arms defaults to absent,index,full. pointer is full plus a CLAUDE.md pointing at the rules, digest is full plus a
CLAUDE.md listing every rule heading, short is full with concise rule bodies (built by build-fixtures.mjs --short-rules),
short-digest is short plus the digest's CLAUDE.md, list is full plus all-rules.md (the rules list house render writes, ADR 0021;
every other arm is rendered without it), short-list is short plus that file; each runs only when named. Each run's runs.jsonl row has \`loads\`: what
Claude Code loaded, from an InstructionsLoaded hook in the generated settings.
--seed N fixes the order the runs launch in. Without it a random seed is drawn; either way it is printed first and recorded
on every row as \`seed\`, so the order can be reproduced.
--dry-run prints the plan and the command and spawns nothing.
Env: ABLATION_CLAUDE_BIN names the binary (default claude).`;

const opts = parseCli(
  process.argv.slice(2),
  {
    out: { type: 'string' }, cases: { type: 'string' }, arms: { type: 'string' }, runs: { type: 'string', numeric: true },
    model: { type: 'string' }, concurrency: { type: 'string', numeric: true }, 'max-total-usd': { type: 'string', numeric: true },
    'assume-usd': { type: 'string', numeric: true }, seed: { type: 'string', numeric: true }, 'retry-errors': { type: 'boolean' },
    'cases-dir': { type: 'string' }, templates: { type: 'string' }, 'dry-run': { type: 'boolean' }, variant: { type: 'string' }, scale: { type: 'string' },
  },
  USAGE,
);
if (!opts.out) {
  process.stderr.write(`--out is required\n${USAGE}\n`);
  process.exit(2);
}
const out = assertNativeLoadOut(opts.out);
const casesDir = opts['cases-dir'] ?? CASES_DIR;
const templates = opts.templates ?? join(out, 'templates');
const runsPerCell = opts.runs ?? 5;
const model = opts.model ?? 'opus';
const concurrency = Math.max(1, opts.concurrency ?? 2);
const maxTotal = opts['max-total-usd'] ?? 120;
const assumeUsd = opts['assume-usd'] ?? 2;
const known = listCases(casesDir);
const cases = !opts.cases || opts.cases === 'all' ? known : opts.cases.split(',');
const arms = opts.arms ? opts.arms.split(',') : ARMS;
for (const c of cases) if (!known.includes(c)) fail(`unknown case ${c}; known: ${known.join(', ')}`);
for (const a of arms) if (!BUILT_ARMS.includes(a)) fail(`unknown arm ${a}; known: ${BUILT_ARMS.join(', ')}`);
const variant = opts.variant ?? 'default';
if (!VARIANTS.includes(variant)) fail(`unknown variant ${variant}; known: ${VARIANTS.join(', ')}`);
for (const c of cases) if (!existsSync(join(casesDir, c, taskFile(variant)))) fail(`case ${c} has no ${taskFile(variant)}`);
const scale = opts.scale ?? DEFAULT_SCALE;
if (!SCALES.includes(scale)) fail(`unknown scale ${scale}; known: ${SCALES.join(', ')}`);
const built = templatesScale(templates);
if (built !== scale) {
  fail(`templates ${templates} were built at scale ${built}, not ${scale}; ${built === DEFAULT_SCALE ? 'rebuild them with build-fixtures.mjs --scale ' + scale : `pass --scale ${built}`} (or use a separate --out)`);
}

function fail(msg) {
  process.stderr.write(`${msg}\n${USAGE}\n`);
  process.exit(2);
}

const runsFile = join(out, 'runs.jsonl');
const claudeArgs = (c) => sessionArgs({ model, maxTurns: c.maxTurns });
const recorded = readJsonl(runsFile);
const other = recorded.find((r) => (r.variant ?? 'default') !== variant);
if (other) fail(`${runsFile} already holds ${other.variant ?? 'default'} runs; use a separate --out for the ${variant} variant`);
const otherScale = recorded.find((r) => (r.scale ?? DEFAULT_SCALE) !== scale);
if (otherScale) fail(`${runsFile} already holds ${otherScale.scale ?? DEFAULT_SCALE}-scale runs; use a separate --out for the ${scale} scale`);

// What each cell still needs: runs recorded already count, errors too unless --retry-errors.
const have = {};
for (const r of recorded) {
  if (opts['retry-errors'] && r.state !== 'completed') continue;
  const k = `${r.case}/${r.arm}`;
  have[k] = (have[k] ?? 0) + 1;
}
const units = [];
for (const c of cases) {
  for (const a of arms) {
    if (!existsSync(join(templates, c, a))) fail(`missing template ${join(templates, c, a)}; run build-fixtures.mjs first`);
    for (let i = have[`${c}/${a}`] ?? 0; i < runsPerCell; i++) units.push({ case: c, arm: a, runId: randomBytes(5).toString('hex') });
  }
}
const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
const order = shuffle(units, seed);
// Every planned run's directory is denied to every other run, before it exists.
const plannedIds = units.map((u) => u.runId);

if (opts['dry-run']) {
  const c = loadCase(casesDir, cases[0], variant);
  const sample = join(out, 'work', '<runId>');
  const argv = [...claudeArgs(c), ...confinementArgs(join(out, 'runs', '<runId>', 'settings.json'))];
  console.log(`${units.length} runs to launch (${cases.length} cases x ${arms.length} arms x ${runsPerCell} runs, less recorded ones), variant ${variant}, scale ${scale}, shuffle seed ${seed}`);
  console.log(`spend so far $${totalSpend(out).toFixed(2)} of $${maxTotal}`);
  console.log(`command (cwd ${sample}/fixture, task prompt on stdin):`);
  console.log(`  ${claudeBin()} ${argv.map((x) => (/[\s{]/.test(x) ? `'${x}'` : x)).join(' ')}`);
  console.log(`env, and nothing else: ${Object.entries(confinedEnv({ bin: join(sample, 'bin') })).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  console.log(`settings (${join(out, 'runs', '<runId>', 'settings.json')}):`);
  console.log(JSON.stringify(confinementSettings({ out, parent: sample, home: homeDir(), runIds: plannedIds.slice(0, 2), loadsDir: join(out, 'runs', '<runId>', 'loads') }), null, 2));
  process.exit(0);
}

mkdirSync(out, { recursive: true });
console.log(`shuffle seed ${seed} (--seed ${seed} reproduces this order)`);
let next = 0;
let done = 0;
let budgetStopped = false;

async function execute(unit) {
  const c = loadCase(casesDir, unit.case, variant);
  const { runId } = unit;
  const parent = join(out, 'work', runId);
  const rundir = join(out, 'runs', runId);
  mkdirSync(rundir, { recursive: true });
  cpSync(join(templates, unit.case, unit.arm), join(parent, 'fixture'), { recursive: true });
  const started = Date.now();
  const res = await launchClaude({
    out, parent, settingsFile: join(rundir, 'settings.json'), loadsDir: join(rundir, 'loads'), args: claudeArgs(c), input: c.prompt,
    timeoutMs: c.timeoutSeconds * 1000, runIds: plannedIds,
  });
  writeFileSync(join(rundir, 'trace.jsonl'), res.stdout);
  if (res.stderr) appendFileSync(join(rundir, 'stderr.txt'), res.stderr);
  const events = parseStream(res.stdout);
  const init = initEvent(events);
  const result = resultEvent(events);
  let state = 'completed';
  let error = null;
  if (res.spawnError) [state, error] = ['error', `spawn failed: ${res.spawnError}`];
  else if (res.timedOut) [state, error] = ['timeout', `timed out after ${c.timeoutSeconds}s`];
  else if (!result) [state, error] = ['error', `no result event (exit ${res.code ?? res.signal})`];
  else if (result.is_error || result.subtype !== 'success') {
    [state, error] = ['error', `${result.subtype ?? 'error'}${typeof result.result === 'string' ? `: ${result.result.slice(0, 200)}` : ''}`];
  }
  const cost = typeof result?.total_cost_usd === 'number' ? result.total_cost_usd : null;
  const names = (xs) => (Array.isArray(xs) ? xs.map((x) => (typeof x === 'string' ? x : x.name ?? JSON.stringify(x))) : []);
  const rec = {
    runId, case: unit.case, arm: unit.arm, variant, scale, seed, state, notEvaluated: state !== 'completed', error,
    requestedModel: model, model: init?.model ?? null,
    loadedPlugins: names(init?.plugins), mcpServers: names(init?.mcp_servers),
    loads: readLoads(join(rundir, 'loads'), { fixture: join(parent, 'fixture'), home: homeDir() }),
    turns: result?.num_turns ?? null, maxTurns: c.maxTurns, costUsd: cost,
    spendUsd: cost ?? assumeUsd, costAssumed: cost === null,
    outsideReach: outsideReach(events, { parent, out, home: homeDir() }),
    ranCheck: ranCheck(toolUses(events)), hookRefusal: hookRefused(events), ...webCalls(events),
    permissionMode: init?.permissionMode ?? null, warnings: [permissionWarning(init)].filter(Boolean),
    exitCode: res.code, signal: res.signal, durationMs: Date.now() - started, finishedAt: new Date().toISOString(),
  };
  appendJsonl(runsFile, rec);
  done++;
  // The row records every plugin; the ones built into Claude Code load in every session and say nothing about isolation.
  const added = names(Array.isArray(init?.plugins) ? init.plugins.filter((p) => !isBuiltInPlugin(p)) : []);
  const warn = (added.length || rec.mcpServers.length ? ` WARNING isolation: plugins [${added}] mcp [${rec.mcpServers}]` : '')
    + rec.warnings.map((w) => ` WARNING ${w}`).join('')
    + (rec.webCalls ? ` WARNING web: ${rec.webCalls} calls, ${rec.webReached} got content` : '')
    + (rec.outsideReach.length ? ` WARNING reach: ${rec.outsideReach.length} tool lines named a path outside the run` : '');
  console.log(`[${done}/${order.length}] ${runId} ${unit.case} ${unit.arm} ${state} $${rec.spendUsd.toFixed(3)}${rec.costAssumed ? ' (assumed)' : ''}${warn}`);
}

async function worker() {
  while (!budgetStopped) {
    const i = next++;
    if (i >= order.length) return;
    const spent = totalSpend(out);
    if (spent >= maxTotal) {
      budgetStopped = true;
      return;
    }
    await execute(order[i]);
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));
const notLaunched = order.length - done;
console.log(`launched ${done} of ${order.length} runs; spend $${totalSpend(out).toFixed(2)} of $${maxTotal}`);
if (budgetStopped) {
  console.log(`BUDGET STOP: --max-total-usd ${maxTotal} reached; ${notLaunched} runs not launched. Raise the cap and rerun to resume.`);
  process.exit(3);
}
