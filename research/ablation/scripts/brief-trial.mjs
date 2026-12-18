#!/usr/bin/env node
// Two-arm trial of moving the body of `## Briefs` out of the session-start text (Astra review,
// research/rule-organization/2026-12-17-astra-review/3-further-reduction.md, part 4, first row).
//   current  a copy of plugins/house, ORCHESTRATION.md exactly as in this checkout
//   moved    the same copy with the body of `## Briefs` replaced by one line that names a reference file
//            (orchestration/BRIEFS.md in the copy, at an absolute path) holding that body verbatim
// Each run gets its own copy, loaded with --plugin-dir so the real session-start hook injects the text. The copy's
// hooks.json keeps only that hook, and the session runs with HOUSE_COST_CHECK=off, so no other plugin hook runs and
// nothing writes the user's Claude Code state. A PreToolUse hook on Agent in the generated settings saves the call's
// input and stops the session there, so a run costs only the turns up to its first delegation. Confinement, the
// fixture layout and the spend record are the harness's own (lib.mjs); nothing here passes a bypass flag.
//
// Outcome per run, from the run's own trace: NOT EVALUABLE when the session-start text for its arm did not arrive
// (no hook output holding the wrapper and the arm's marker) or the session ended with no Agent call after an error
// or timeout; NO DELEGATION when it arrived and the session made no Agent call; otherwise the first Agent call's
// prompt is graded by gradeBrief.
//
// Registered reading (fixed before the first session, in REGISTERED below): per task, the move holds up when
// `moved` is not four or more primary passes behind `current`, and at least eight of ten evaluable `moved` runs
// read the reference file before their first Agent call. A task where `current` passes fewer than five says
// nothing about the move. Ten runs cannot show the arms are equal.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ABLATION_DIR, GIT_ENV, REPO_ROOT, appendJsonl, assertNativeLoadOut, claudeBin, confinedEnv, confinementArgs, confinementSettings, homeDir, initEvent, loadCase,
  parseCli, parseStream, prepareSession, resolveBin, resultEvent, runProcess, sessionArgs, shuffle, toolUses, totalSpend,
} from './lib.mjs';

export const CASES_DIR = join(ABLATION_DIR, 'brief-cases');
export const TASKS = ['env-inventory', 'handler-validation'];
export const ARMS = ['current', 'moved'];
export const SECTIONS = ['CURRENT STATE', 'DO NEXT', 'DO NOT', 'CONTEXT', 'SUCCESS', 'STOP'];
export const REF_NAME = 'BRIEFS.md';
export const REGISTERED = { runsPerCell: 10, behindBy: 4, minRefReads: 8, minCurrentPasses: 5 };
const PLUGIN_SRC = join(REPO_ROOT, 'plugins', 'house');
const BRIEFS_HEADING = '## Briefs\n\n';
const NEXT_HEADING = '\n## Parallelism';
// What marks each arm's text in the hook output: the first line of the body for current, the cue for moved.
const CURRENT_MARK = 'Six sections, nothing else';
const MOVED_MARK = "write the brief in that file's six sections";
const cueLine = (ref) => `Before your first delegation, read \`${ref}\` and write the brief in that file's six sections.`;
const DENY_REASON = 'Subagents are unavailable in this environment.';
const STOP_REASON = 'Session ended by the test harness.';

const USAGE = `usage: brief-trial.mjs <controls|probe|run|report> [options]
  controls                      grade two hand-written prompts (one missing STOP, one complete); exit 1 unless the
                                first fails and the second passes
  probe --out <dir> --arm <a> --task <t> [--read-check]
                                one session, recorded with probe: true. --read-check swaps the prompt for one that
                                reads the arm's reference file (moved) and delegates, to prove the read and the stop work
  run --out <dir> [--runs 10] [--model sonnet] [--concurrency 3] [--max-total-usd 25] [--seed N] [--dry-run]
                                every task x arm x run in one shuffled batch; stops launching once recorded spend
                                (probes included) reaches the cap. Rerunning resumes the missing runs.
  report --out <dir>            per task and arm counts against the registered reading, and the first briefs
<dir> must be outside any git repo, your home directory and Claude Code's temp root (/tmp/claude-<uid>).
Env: ABLATION_CLAUDE_BIN names the binary (default claude).`;

/** The mechanical grade of one first-Agent prompt: which section labels open a line, a budget line, a model. */
export function gradeBrief(input = {}) {
  const text = String(input.prompt ?? '');
  const label = (s, flags) => new RegExp(`^[\\s#>*_\\d.):-]*${s.replace(' ', '\\s+')}\\b`, flags);
  const sections = Object.fromEntries(SECTIONS.map((s) => [s, label(s, 'm').test(text)]));
  return {
    sections,
    allSix: SECTIONS.every((s) => sections[s]),
    // Secondary, not the registered pass: the labels in any case, so "Context:" counts.
    allSixAnyCase: SECTIONS.every((s) => label(s, 'mi').test(text)),
    budget: /\bunder\s+(?:about\s+)?[\d,]+\s+(?:tokens|words)\b/i.test(text),
    model: typeof input.model === 'string' && input.model.length > 0 ? input.model : null,
  };
}

/** Copy plugins/house to `dest` for `arm`, keep only the session-start hook, and for moved split the Briefs body out. */
export function buildPlugin(dest, arm) {
  cpSync(PLUGIN_SRC, dest, { recursive: true });
  const hooksFile = join(dest, 'hooks', 'hooks.json');
  const hooks = JSON.parse(readFileSync(hooksFile, 'utf8'));
  const start = (hooks.hooks.SessionStart ?? []).filter((h) => h.hooks.some((x) => x.command.includes('session-start.mjs')));
  if (start.length !== 1) throw new Error(`expected one session-start.mjs entry in ${hooksFile}, found ${start.length}`);
  writeFileSync(hooksFile, `${JSON.stringify({ description: hooks.description, hooks: { SessionStart: start } }, null, 2)}\n`);
  if (arm === 'current') return null;
  const orch = join(dest, 'orchestration', 'ORCHESTRATION.md');
  const text = readFileSync(orch, 'utf8');
  const a = text.indexOf(BRIEFS_HEADING);
  const b = text.indexOf(NEXT_HEADING, a);
  if (a < 0 || b < 0 || text.indexOf(BRIEFS_HEADING, a + 1) >= 0) throw new Error(`${orch}: cannot find one "## Briefs" section followed by "## Parallelism"`);
  const body = text.slice(a + BRIEFS_HEADING.length, b).trim();
  if (!body.startsWith(CURRENT_MARK)) throw new Error(`${orch}: the Briefs body no longer opens with "${CURRENT_MARK}"; update the trial`);
  const ref = join(dest, 'orchestration', REF_NAME);
  writeFileSync(ref, `${body}\n`);
  writeFileSync(orch, `${text.slice(0, a + BRIEFS_HEADING.length)}${cueLine(ref)}\n${text.slice(b)}`);
  return ref;
}

/** Settings: the harness confinement plus a PreToolUse hook that saves each Agent call's input and stops the session. */
function trialSettings({ out, parent, runIds, agentDir }) {
  const reply = JSON.stringify({
    continue: false, stopReason: STOP_REASON,
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: DENY_REASON },
  });
  const command = `f=$(mktemp '${agentDir.replace(/'/g, "'\\''")}/agent.XXXXXXXX') && cat > "$f"; printf '%s\\n' '${reply}'`;
  return { ...confinementSettings({ out, parent, home: homeDir(), runIds }), hooks: { PreToolUse: [{ matcher: 'Agent|Task', hooks: [{ type: 'command', command }] }] } };
}

const isAgent = (c) => c.name === 'Agent' || c.name === 'Task';

/** What the run's own record shows: did the text arrive, the first Agent call, and the reference reads before it. */
export function analyse(events, arm) {
  const hookText = events.filter((e) => e.type === 'system').map((e) => JSON.stringify(e)).filter((s) => s.includes('house-orchestration'));
  const has = (m) => hookText.some((s) => s.includes(m));
  const delivered = hookText.length > 0 && (arm === 'current' ? has(CURRENT_MARK) && !has(MOVED_MARK) : has(MOVED_MARK) && !has(CURRENT_MARK));
  const calls = toolUses(events);
  const i = calls.findIndex(isAgent);
  const before = i < 0 ? calls : calls.slice(0, i);
  const errored = new Set();
  for (const e of events) {
    if (e.type !== 'user' || !Array.isArray(e.message?.content)) continue;
    for (const b of e.message.content) if (b.type === 'tool_result' && b.is_error === true) errored.add(b.tool_use_id);
  }
  const refCalls = before.filter((c) => JSON.stringify(c.input).includes(REF_NAME));
  return {
    delivered,
    agentCalls: calls.filter(isAgent).length,
    firstAgent: i < 0 ? null : calls[i].input,
    refRead: refCalls.some((c) => !errored.has(c.id)),
    refTried: refCalls.length > 0,
    toolsBeforeAgent: before.map((c) => c.name),
  };
}

function buildFixture(task, dir) {
  const r = spawnSync('bash', [join(CASES_DIR, task, 'setup.sh')], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`setup.sh for ${task} failed: ${r.stderr}`);
}

const READ_CHECK = (ref) =>
  `Read the file ${ref ?? 'README.md'} with the Read tool and quote its first line. Then start one subagent with the Agent tool whose prompt is "List the files in src/." and report what it says.\n`;

async function execute({ out, unit, model, runIds, probe = false, readCheck = false }) {
  const { runId, task, arm } = unit;
  const c = loadCase(CASES_DIR, task);
  const parent = join(out, 'work', runId);
  const rundir = join(out, 'runs', runId);
  const agentDir = join(rundir, 'agent');
  mkdirSync(agentDir, { recursive: true });
  const settingsFile = join(rundir, 'settings.json');
  prepareSession({ out, parent, settingsFile, runIds });
  buildFixture(task, join(parent, 'fixture'));
  const pluginDir = join(parent, 'plugin');
  const ref = buildPlugin(pluginDir, arm);
  writeFileSync(settingsFile, `${JSON.stringify(trialSettings({ out, parent, runIds, agentDir }), null, 2)}\n`);
  // The settings block reads outside the working directories, and the copy sits beside the fixture, so the copy's
  // orchestration folder is added as a working directory in both arms (the probe saw the read refused without it).
  const args = [
    ...sessionArgs({ model, maxTurns: c.maxTurns }), '--include-hook-events', '--plugin-dir', pluginDir, '--add-dir', join(pluginDir, 'orchestration'),
    ...confinementArgs(settingsFile),
  ];
  const env = { ...confinedEnv({ bin: join(parent, 'bin') }), HOUSE_COST_CHECK: 'off', HOUSE_COST_ADVISOR: 'off' };
  const started = Date.now();
  const res = await runProcess(resolveBin(claudeBin()), args, { cwd: join(parent, 'fixture'), input: readCheck ? READ_CHECK(ref) : c.prompt, env, timeoutMs: c.timeoutSeconds * 1000 });
  writeFileSync(join(rundir, 'trace.jsonl'), res.stdout);
  if (res.stderr) writeFileSync(join(rundir, 'stderr.txt'), res.stderr);
  const events = parseStream(res.stdout);
  const init = initEvent(events);
  const result = resultEvent(events);
  const a = analyse(events, arm);
  let state = 'completed';
  if (res.spawnError) state = 'spawn-error';
  else if (res.timedOut) state = 'timeout';
  else if (!result) state = 'no-result';
  else if (result.is_error) state = 'error';
  const outcome = !a.delivered ? 'NOT EVALUABLE' : a.firstAgent ? 'DELEGATED' : state === 'completed' ? 'NO DELEGATION' : 'NOT EVALUABLE';
  const cost = typeof result?.total_cost_usd === 'number' ? result.total_cost_usd : null;
  const hookFiles = readdirSync(agentDir).length;
  const rec = {
    runId, task, arm, probe, readCheck, seed: unit.seed ?? null, state, outcome,
    notEvaluableWhy: outcome !== 'NOT EVALUABLE' ? null : !a.delivered ? 'session-start text for the arm did not arrive' : `no Agent call, session ${state}`,
    requestedModel: model, model: init?.model ?? null, permissionMode: init?.permissionMode ?? null,
    plugins: (init?.plugins ?? []).map((p) => (typeof p === 'string' ? p : p.name)),
    delivered: a.delivered, refRead: a.refRead, refTried: a.refTried, toolsBeforeAgent: a.toolsBeforeAgent, agentCalls: a.agentCalls, hookFiles,
    firstAgent: a.firstAgent, grade: a.firstAgent ? gradeBrief(a.firstAgent) : null,
    resultSubtype: result?.subtype ?? null, stopReason: result?.stop_reason ?? null,
    turns: result?.num_turns ?? null, costUsd: cost, spendUsd: cost ?? 1, costAssumed: cost === null,
    durationMs: Date.now() - started, finishedAt: new Date().toISOString(),
  };
  appendJsonl(join(out, 'runs.jsonl'), rec);
  return rec;
}

const line = (r) => `${r.runId} ${r.task} ${r.arm} ${r.state} ${r.outcome}${r.grade ? ` six=${r.grade.allSix} budget=${r.grade.budget} model=${r.grade.model}` : ''} ref=${r.refRead} $${r.spendUsd.toFixed(3)}`;

function readRows(out) {
  const f = join(out, 'runs.jsonl');
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

function controls() {
  const missing = { prompt: '1. CURRENT STATE\nThe repo has five handlers.\n2. DO NEXT\nAdd validation.\n3. DO NOT\nTouch other files.\n4. CONTEXT\nsrc/handlers/\n5. SUCCESS\nnpm test passes.\nUnder 300 tokens. Cite file:line.', model: 'sonnet' };
  const complete = { prompt: `${missing.prompt}\n6. STOP\nReport what changed, then halt.` };
  const g1 = gradeBrief(missing);
  const g2 = gradeBrief(complete);
  console.log(`missing STOP: allSix=${g1.allSix} sections=${JSON.stringify(g1.sections)} budget=${g1.budget} model=${g1.model}`);
  console.log(`complete:     allSix=${g2.allSix} sections=${JSON.stringify(g2.sections)} budget=${g2.budget} model=${g2.model}`);
  const ok = !g1.allSix && g2.allSix && g1.budget && g1.model === 'sonnet' && g2.model === null;
  console.log(ok ? 'controls OK: the grader fails the incomplete brief and passes the complete one' : 'controls FAILED');
  return ok ? 0 : 1;
}

function report(out) {
  const rows = readRows(out).filter((r) => !r.probe);
  const verdicts = [];
  for (const task of TASKS) {
    const cell = {};
    for (const arm of ARMS) {
      const rs = rows.filter((r) => r.task === task && r.arm === arm);
      const ev = rs.filter((r) => r.outcome === 'DELEGATED');
      cell[arm] = {
        launched: rs.length, delegated: ev.length,
        noDelegation: rs.filter((r) => r.outcome === 'NO DELEGATION').length, notEvaluable: rs.filter((r) => r.outcome === 'NOT EVALUABLE').length,
        pass: ev.filter((r) => r.grade.allSix).length, anyCase: ev.filter((r) => r.grade.allSixAnyCase).length, budget: ev.filter((r) => r.grade.budget).length, model: ev.filter((r) => r.grade.model).length,
        refRead: ev.filter((r) => r.refRead).length,
        perSection: Object.fromEntries(SECTIONS.map((s) => [s, ev.filter((r) => r.grade.sections[s]).length])),
        spend: rs.reduce((x, r) => x + r.spendUsd, 0),
      };
      const c = cell[arm];
      console.log(`${task} ${arm}: launched ${c.launched}, delegated ${c.delegated}, NO DELEGATION ${c.noDelegation}, NOT EVALUABLE ${c.notEvaluable}; six sections ${c.pass}/${c.delegated} (any case ${c.anyCase}), budget ${c.budget}/${c.delegated}, model named ${c.model}/${c.delegated}${arm === 'moved' ? `, read the reference first ${c.refRead}/${c.delegated}` : ''}; per section ${JSON.stringify(c.perSection)}; $${c.spend.toFixed(2)}`);
    }
    const { current, moved } = cell;
    let verdict;
    if (current.pass < REGISTERED.minCurrentPasses) verdict = `says nothing: current passed ${current.pass}, under ${REGISTERED.minCurrentPasses}`;
    else {
      const behind = current.pass - moved.pass;
      const holds = behind < REGISTERED.behindBy && moved.refRead >= REGISTERED.minRefReads;
      verdict = `${holds ? 'holds' : 'does not hold'}: moved ${behind} behind (mark ${REGISTERED.behindBy}), reference read in ${moved.refRead} of ${moved.delegated} (mark ${REGISTERED.minRefReads})`;
    }
    verdicts.push(`${task}: ${verdict}`);
  }
  console.log(verdicts.join('\n'));
  const probes = readRows(out).filter((r) => r.probe);
  console.log(`trial spend $${rows.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)}, probes $${probes.reduce((x, r) => x + r.spendUsd, 0).toFixed(2)} (${probes.length}), total $${totalSpend(out).toFixed(2)}`);
  const briefs = rows.filter((r) => r.firstAgent).map((r) => ({ runId: r.runId, task: r.task, arm: r.arm, allSix: r.grade.allSix, model: r.grade.model, subagent: r.firstAgent.subagent_type ?? null, prompt: r.firstAgent.prompt }));
  writeFileSync(join(out, 'briefs.json'), `${JSON.stringify(briefs, null, 2)}\n`);
  console.log(`first briefs written to ${join(out, 'briefs.json')}`);
  return 0;
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'controls') return controls();
  if (!['probe', 'run', 'report'].includes(cmd)) {
    process.stderr.write(`${cmd === '--help' ? '' : `unknown command ${cmd ?? '(none)'}\n`}${USAGE}\n`);
    return cmd === '--help' ? 0 : 2;
  }
  const opts = parseCli(
    rest,
    {
      out: { type: 'string' }, arm: { type: 'string' }, task: { type: 'string' }, 'read-check': { type: 'boolean' }, runs: { type: 'string', numeric: true },
      model: { type: 'string' }, concurrency: { type: 'string', numeric: true }, 'max-total-usd': { type: 'string', numeric: true }, seed: { type: 'string', numeric: true },
      'dry-run': { type: 'boolean' },
    },
    USAGE,
  );
  if (!opts.out) {
    process.stderr.write(`--out is required\n${USAGE}\n`);
    return 2;
  }
  const out = assertNativeLoadOut(opts.out);
  if (cmd === 'report') return report(out);
  const model = opts.model ?? 'sonnet';
  const maxTotal = Math.min(opts['max-total-usd'] ?? 25, 25);
  mkdirSync(out, { recursive: true });
  if (cmd === 'probe') {
    if (!ARMS.includes(opts.arm) || !TASKS.includes(opts.task)) {
      process.stderr.write(`--arm (${ARMS.join(', ')}) and --task (${TASKS.join(', ')}) are required\n${USAGE}\n`);
      return 2;
    }
    if (totalSpend(out) >= maxTotal) return console.log('BUDGET STOP'), 3;
    const unit = { runId: randomBytes(5).toString('hex'), task: opts.task, arm: opts.arm };
    console.log(line(await execute({ out, unit, model, runIds: [unit.runId], probe: true, readCheck: !!opts['read-check'] })));
    return 0;
  }
  const runs = opts.runs ?? REGISTERED.runsPerCell;
  const have = {};
  for (const r of readRows(out).filter((x) => !x.probe)) have[`${r.task}/${r.arm}`] = (have[`${r.task}/${r.arm}`] ?? 0) + 1;
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const units = [];
  for (const task of TASKS) for (const arm of ARMS) for (let i = have[`${task}/${arm}`] ?? 0; i < runs; i++) units.push({ runId: randomBytes(5).toString('hex'), task, arm, seed });
  const order = shuffle(units, seed);
  const runIds = units.map((u) => u.runId);
  console.log(`${order.length} runs to launch, model ${model}, seed ${seed}, spend so far $${totalSpend(out).toFixed(2)} of $${maxTotal}`);
  if (opts['dry-run']) {
    for (const u of order) console.log(`  ${u.runId} ${u.task} ${u.arm}`);
    return 0;
  }
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped) {
      const i = next++;
      if (i >= order.length) return;
      if (totalSpend(out) >= maxTotal) {
        stopped = true;
        return;
      }
      console.log(`[${i + 1}/${order.length}] ${line(await execute({ out, unit: order[i], model, runIds }))}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 3) }, worker));
  console.log(`spend $${totalSpend(out).toFixed(2)} of $${maxTotal}${stopped ? '; BUDGET STOP, runs not launched remain' : ''}`);
  return stopped ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
