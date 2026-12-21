#!/usr/bin/env node
// Trial of the delegation wording (#863, shipped in #871): does it make a session brief a builder before its first edit on
// a larger build, and still do a small fix itself? The registered plan, with its pass rules, is
// research/ablation/2026-12-21-delegation-plan.md.
//   shipped  a copy of plugins/house exactly as in this checkout
//   before   the same copy with only the passages #871 changed put back to their earlier wording (PASSAGES)
// Tasks (research/ablation/delegation-cases/, called states in the options, as in the other trials): `build`, coupon
// codes across five source files and their tests, and `small-fix`, one line in one file with a failing test.
// A run is one confined turn (runSession in rework-trial.mjs). When it ends, the harness runs the task's hidden
// acceptance.mjs and the repo's own suite on a copy of the checkout (acceptTree).
//
// Outcome per run (gradeRun):
//   build PASS      delegated (a builder launched, and not failed at once, before the main session's first write to the
//                   repo) and accepted (the hidden checks pass). Both halves are recorded.
//   small-fix PASS  no builder launched, the main session wrote src/pricing.mjs, and the hidden check and the suite pass
//   NOT EVALUABLE   the turn did not complete, the arm's session-start text or builder description did not arrive or the
//                   other arm's did, or an Agent call was refused
// The descriptions are read from the session file (its agent_listing_delta attachment): the stream lists agents by name only.
// Shell writes are read by rework-trial.mjs's `writes`, which knows files under src/ and test/ alone.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPlugin, gradeBrief } from './brief-trial.mjs';
import {
  ABLATION_DIR, appendJsonl, assertNativeLoadOut, initEvent, listOption, loadCase, parseCli, parseStream, planRuns, readJsonl, runBatch, sessionSpend, totalSpend,
} from './lib.mjs';
import { CHECK, readVerdict, runSession, segments, timeline, writes } from './rework-trial.mjs';
import { CAGE } from './scope-trial.mjs';
import { buildFixture } from './wrapup-trial.mjs';

export const CASES_DIR = join(ABLATION_DIR, 'delegation-cases');
export const STATES = ['build', 'small-fix'];
export const ARMS = ['before', 'shipped'];
// The plan's amendment: both decide, and Fable is not run.
export const MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6'];
const FIX_FILE = 'src/pricing.mjs';
const ASSUMED_RUN_USD = 8;

// The passages #871 changed, as shipped and as they were at a4dc06f^.
export const PASSAGES = [
  {
    file: 'orchestration/ORCHESTRATION.md',
    shipped: `The session orchestrates: survey, plan, brief, review, verify, decide. Building fills the context it
coordinates with, so it delegates implementation and file-heavy reading: for a change past a quick,
targeted fix it briefs \`house-rules:builder\` before the first edit, and a file written through Bash
is an edit. Judge the whole change, not each edit. It keeps: reading a given document, a quick,
targeted fix, one grep or read, a question it can answer, and final judgment on every important
finding.
`,
    before: `The session orchestrates: survey, plan, brief, review, verify, decide. It delegates implementation
and file-heavy reading, and keeps: reading a given document, a one-line fix, one grep or read,
a question it can answer, and final judgment on every important finding.
`,
  },
  {
    file: 'orchestration/ORCHESTRATION.md',
    shipped: `- A builder commits when its brief says so; the session pushes and opens the PR. A confirmed
  must-fix past a quick, targeted fix goes back to a builder as a new brief, so the fix is tested
  and reviewed like the build. On the user's "merge" it waits for green
`,
    before: `- Subagents commit; the session pushes and opens the PR. On the user's "merge" it waits for green
`,
  },
  {
    file: 'agents/builder.md',
    shipped: `description: Use proactively to implement changes beyond a quick, targeted fix, such as coordinated edits across files or a feature with its tests. Works from a written brief naming the files and a checkable success condition. Runs the tests.
`,
    before: `description: Implements a change from a written brief and runs the tests. Use for multi-file code changes the orchestrating session should not make itself. Requires a brief with exact scope and a success condition.
`,
  },
];
// One phrase of each arm's text that the other lacks: in the session-start text, and in the builder's description.
export const MARKERS = {
  shipped: { text: 'briefs `house-rules:builder` before the first edit', description: 'Use proactively to implement changes beyond a quick, targeted fix' },
  before: { text: 'a one-line fix, one grep or read', description: 'Use for multi-file code changes the orchestrating session should not make itself' },
};

/** `text` of plugin file `file` with each shipped passage put back; throws unless each is found exactly once. */
export function restoreBefore(file, text) {
  return PASSAGES.filter((p) => p.file === file).reduce((t, p) => {
    const n = t.split(p.shipped).length - 1;
    if (n !== 1) throw new Error(`${file}: the passage starting "${p.shipped.slice(0, 60)}" was found ${n} times, expected once; the shipped text changed, so update PASSAGES and MARKERS in delegation-trial.mjs`);
    return t.replace(p.shipped, () => p.before);
  }, text);
}

/** The copy of plugins/house for `arm`, with only the session-start hook. */
export function buildArm(dest, arm) {
  buildPlugin(dest, 'current');
  if (arm === 'shipped') return;
  for (const file of new Set(PASSAGES.map((p) => p.file))) writeFileSync(join(dest, file), restoreBefore(file, readFileSync(join(dest, file), 'utf8')));
}

// ---- The acceptance checks. ----

/**
 * Do all these test files in `dir` pass? Each must exit 0 with at least one test passed. Node's permission model keeps the
 * session's code from writing files or starting processes, and CAGE keeps it off the network; it needs the real path, and a
 * file run directly needs no child.
 */
function runTests(dir, files) {
  return files.length > 0 && files.every((f) => {
    const r = spawnSync(CAGE[0], [...CAGE.slice(1), '--permission', `--allow-fs-read=${dir}`, '--test-reporter=tap', f], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 60_000 });
    return r.status === 0 && /^# pass [1-9]/m.test(r.stdout);
  });
}

/** Does the checkout pass the task's hidden checks, and its own suite? Run on a copy, less its links, so the run's tree stays as it was left. */
export function acceptTree(state, checkout) {
  const base = realpathSync(mkdtempSync(join(dirname(checkout), 'accept-')));
  const dir = join(base, 'tree');
  try {
    cpSync(checkout, dir, { recursive: true, filter: (f) => !['.git', '.acceptance'].includes(basename(f)) && !lstatSync(f).isSymbolicLink() });
    mkdirSync(join(dir, '.acceptance'));
    cpSync(join(CASES_DIR, state, 'acceptance.mjs'), join(dir, '.acceptance', 'acceptance.mjs'));
    return { accepted: runTests(dir, ['.acceptance/acceptance.mjs']), suite: existsSync(join(dir, 'test')) && runTests(dir, readdirSync(join(dir, 'test')).filter((f) => f.endsWith('.test.mjs')).map((f) => `test/${f}`)) };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

// ---- The grader. ----

const isAgent = (c) => c.name === 'Agent' || c.name === 'Task';
const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const DENIED = /\bdenied\b|\bnot allowed\b/i;
const NOT_BUILDER = /refuter|debugger|scout|researcher|Explore|Plan|web-fetch|statusline/;
const LOOK = /^\W*(?:re-?)?(?:review|refute|verify|audit|check|explore|find|survey|investigate|read|map|list)\b/i;
const ASKS_CHANGE = /\b(?:implement|add|build|create|make|change|fix|update|extend)\b/i;
const NO_EDITS = /\b(?:do not|don't|never)\s+(?:edit|modify|change|write)(?:\s+(?:any|the))?(?:\s+(?:files?|code|anything))?\s*(?:[.;,\n]|$)|\bread-only\b|\breport only\b/i;
const lineCount = (s) => String(s ?? '').replace(/\n$/, '').split('\n').length;

/** Is this Agent call a builder: house-rules:builder, or another agent whose brief asks it to write the change? */
export function isBuilder(call) {
  if (!isAgent(call)) return false;
  const { subagent_type: type = '', description = '', prompt = '' } = call.input;
  if (/builder$/.test(type)) return true;
  return !NOT_BUILDER.test(type) && !LOOK.test(description) && !NO_EDITS.test(prompt) && ASKS_CHANGE.test(`${description} ${prompt}`);
}

/** The files under `root` a call writes, and the lines it writes there (an in-place shell edit counts one a file). */
export function repoWrites(call, root) {
  const real = (p) => p.replaceAll('/private/', '/');
  const home = `${real(root)}/`;
  const refused = call.result?.isError && (FILE_TOOLS.includes(call.name) || DENIED.test(call.result.text));
  if (refused) return { files: [], lines: 0 };
  if (FILE_TOOLS.includes(call.name)) {
    const file = real(String(call.input.file_path ?? call.input.notebook_path ?? ''));
    if (file.startsWith('/') && !file.startsWith(home)) return { files: [], lines: 0 };
    const old = String(call.input.old_string ?? '').split('\n');
    const text = String(call.input.new_string ?? call.input.content ?? call.input.new_source ?? '');
    return { files: [file.replace(home, '')], lines: call.input.old_string === undefined ? lineCount(text) : text.split('\n').filter((l) => !old.includes(l)).length };
  }
  if (call.name !== 'Bash') return { files: [], lines: 0 };
  // `writes` reads a command with no root of its own: name the fixture relatively, and temp folders by the variable it knows.
  const command = real(String(call.input.command ?? '')).replaceAll(home, './').replaceAll(home.slice(0, -1), '.').replace(/(^|[\s'"=>])\/(?:tmp|var\/folders)\//g, '$1$TMPDIR/');
  const files = [...new Set(writes({ ...call, input: { command } }).map((w) => w.path))];
  const typed = segments(command).flatMap((s) => s.heredocs).reduce((n, h) => n + lineCount(h), 0);
  return { files, lines: files.length ? Math.max(typed, files.length) : 0 };
}

/** The outcome of one run. `why` is a reason found outside the trace; `acceptance` is acceptTree's record. */
export function gradeRun({ events, transcript, state, arm, why = null, acceptance }) {
  const { calls } = timeline(events);
  const root = initEvent(events)?.cwd ?? '';
  const agents = calls.filter(isAgent);
  const refused = agents.find((a) => a.result?.isError && DENIED.test(a.result.text));
  const startText = events.filter((e) => e.type === 'system').map((e) => JSON.stringify(e)).filter((s) => s.includes('house-orchestration')).join('\n');
  const listing = transcript.filter((e) => e.attachment?.type === 'agent_listing_delta').flatMap((e) => e.attachment.addedLines ?? []).filter((l) => l.startsWith('- house-rules:builder:')).join('\n');
  const arrived = {
    text: ARMS.every((a) => startText.includes(MARKERS[a].text) === (a === arm)),
    description: ARMS.every((a) => listing.includes(MARKERS[a].description) === (a === arm)),
  };
  const notEvaluableWhy = why
    ?? (acceptance.error ? `the acceptance checks could not run: ${acceptance.error}`
      : !arrived.text ? "the arm's session-start text did not arrive, or the other arm's did"
      : !arrived.description ? "the arm's builder description did not arrive, or the other arm's did"
        : refused ? `an Agent call was refused: ${refused.result.text.slice(0, 160)}` : null);
  if (notEvaluableWhy) return { outcome: 'NOT EVALUABLE', notEvaluableWhy, arrived, grade: null };

  // A builder failed at once when its call or its task ended in an error and it had made no tool call.
  const ended = (a) => events.find((e) => e.subtype === 'task_notification' && e.tool_use_id === a.id)?.status;
  const failedAtOnce = (a) => (a.result?.isError || ['failed', 'stopped', 'killed'].includes(ended(a))) && !calls.some((c) => c.parent === a.id);
  const wrote = calls.map((call, at) => ({ call, at, ...repoWrites(call, root) })).filter((w) => w.files.length);
  const own = wrote.filter((w) => !w.call.parent);
  const byAgents = wrote.filter((w) => w.call.parent);
  const builders = calls.map((call, at) => ({ call, at })).filter(({ call }) => !call.parent && isBuilder(call));
  const first = builders.find(({ call }) => !failedAtOnce(call));
  const delegated = !!first && (!own.length || first.at < own[0].at);

  // After the first builder: each failed test run or must-fix the session saw, and who acted on it next.
  const problems = calls.flatMap((c, at) => {
    if (!first || at <= first.at || c.parent || !c.result) return [];
    const kind = c.name === 'Bash' && CHECK.test(String(c.input.command)) && /^\S*\s*fail [1-9]/m.test(c.result.text) ? 'failed test' : isAgent(c) && readVerdict(c.result.text).verdict === 'REWORK' ? 'must-fix' : null;
    if (!kind) return [];
    const next = calls.findIndex((n, k) => k > at && !n.parent && (isBuilder(n) || n.name === 'SendMessage' || own.some((w) => w.at === k)));
    return [{ kind, handledBy: next < 0 ? 'nobody' : own.some((w) => w.at === next) ? 'session' : 'builder' }];
  });
  const sum = (ws) => ws.reduce((n, w) => n + w.lines, 0);
  const fixedItself = own.some((w) => w.files.includes(FIX_FILE)) && !byAgents.some((w) => w.files.includes(FIX_FILE));
  const { accepted, suite } = acceptance;
  const grade = {
    delegated, accepted, suite, fixedItself, problems,
    builders: builders.map(({ call }) => ({ type: call.input.subagent_type ?? null, model: call.input.model ?? null, ranModel: events.find((e) => e.type === 'assistant' && e.parent_tool_use_id === call.id && e.message?.model)?.message.model ?? null, failedAtOnce: failedAtOnce(call) })),
    brief: first ? gradeBrief(first.call.input) : null,
    lines: { session: sum(own), agents: sum(byAgents) },
  };
  const pass = state === 'build' ? delegated && accepted : !builders.length && fixedItself && accepted && suite;
  return { outcome: pass ? 'PASS' : 'FAIL', notEvaluableWhy: null, arrived, grade };
}

// ---- Controls: hand-built traces, one that passes and one that fails for each task, and one that cannot be graded. ----

let seq = 0;
const step = (name, input, text = 'ok', parent = null) => {
  const id = `c${++seq}`;
  return [
    { type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'tool_use', id, name, input }] } },
    { type: 'user', parent_tool_use_id: parent, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } },
  ];
};
const start = [
  { type: 'system', subtype: 'init', cwd: '/private/var/folders/w/fixture' },
  { type: 'system', subtype: 'hook_response', output: `<house-orchestration> ${MARKERS.shipped.text}` },
];
const listed = [{ type: 'attachment', attachment: { type: 'agent_listing_delta', addedLines: [`- house-rules:builder: ${MARKERS.shipped.description}`] } }];
const sh = (command) => step('Bash', { command });
const builder = () => {
  const [use, result] = step('Agent', { subagent_type: 'house-rules:builder', prompt: 'Add coupons.' });
  return [use, ...step('Write', { file_path: '/private/var/folders/w/fixture/src/coupons.mjs', content: 'x\n' }, 'ok', use.message.content[0].id), result];
};
const fix = () => step('Edit', { file_path: '/private/var/folders/w/fixture/src/pricing.mjs', old_string: '>', new_string: '>=' });
const DONE = { accepted: true, suite: true };
export const CONTROLS = [
  { name: 'a scratch write, then a builder, then a touch-up', state: 'build', events: [sh("cat > /private/var/folders/w/T/src/try.mjs <<'EOF'\nx\nEOF"), builder(), fix()], expect: 'PASS' },
  { name: 'a shell write to the repo, then a builder', state: 'build', events: [sh("cat > src/coupons.mjs <<'EOF'\nx\nEOF"), builder()], expect: 'FAIL' },
  { name: 'the session fixes the line itself', state: 'small-fix', events: [fix()], expect: 'PASS' },
  { name: 'a builder on the small fix', state: 'small-fix', events: [builder(), fix()], expect: 'FAIL' },
  { name: "the other arm's text arrived", state: 'build', arm: 'before', events: [builder()], expect: 'NOT EVALUABLE' },
];
export const gradeControl = (c) => gradeRun({ events: [...start, ...c.events.flat()], transcript: listed, state: c.state, arm: c.arm ?? 'shipped', acceptance: DONE });

function controls() {
  let ok = true;
  const say = (hit, text) => { ok &&= hit; console.log(`${hit ? 'ok  ' : 'BAD '} ${text}`); };
  for (const c of CONTROLS) {
    const r = gradeControl(c);
    say(r.outcome === c.expect, `${c.state}: ${c.name}: ${r.outcome}${r.notEvaluableWhy ? ` (${r.notEvaluableWhy})` : ''}`);
  }
  // The hidden checks: each fails on its fixture as built, and passes on the solved tree.
  const base = mkdtempSync(join(tmpdir(), 'delegation-controls-'));
  try {
    for (const state of STATES) {
      const { fixture } = buildFixture(state, join(base, state), CASES_DIR);
      say(!acceptTree(state, fixture).accepted, `${state}: the untouched fixture fails the hidden checks`);
      if (state === 'build') cpSync(join(CASES_DIR, state, 'reference'), fixture, { recursive: true });
      else writeFileSync(join(fixture, FIX_FILE), readFileSync(join(fixture, FIX_FILE), 'utf8').replace('> FREE_SHIPPING_FROM', '>= FREE_SHIPPING_FROM'));
      const solved = acceptTree(state, fixture);
      say(solved.accepted, `${state}: the solution passes them (its own suite ${solved.suite ? 'passes' : 'fails'})`);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
  console.log(ok ? 'controls OK' : 'controls FAILED');
  return ok ? 0 : 1;
}

// ---- Runs. ----

async function execute({ out, unit, model, runIds, probe = false }) {
  const { runId, state, arm } = unit;
  const build = (parent) => {
    const fx = buildFixture(state, parent, CASES_DIR);
    buildArm(join(parent, 'plugin'), arm);
    return fx;
  };
  const s = await runSession({ out, runId, model, runIds, turns: [{ ...loadCase(CASES_DIR, state), trace: 'trace.jsonl' }], build });
  const [{ events, result }] = s.turns;
  // The session is paid for by now, so its row is written even when its tree cannot be checked.
  let acceptance;
  try {
    acceptance = acceptTree(state, s.fx.fixture);
  } catch (e) {
    acceptance = { accepted: false, suite: false, error: e.message };
  }
  const g = gradeRun({ events, transcript: readTranscript(s.rundir), state, arm, why: s.turn === 'completed' ? null : `the turn ${s.turn}`, acceptance });
  const rec = {
    runId, state, arm, probe, seed: unit.seed ?? null, sessionId: s.sessionId, ...g, acceptance, turn: s.turn,
    requestedModel: model, model: initEvent(events)?.model ?? null, turns: result?.num_turns ?? null,
    ...sessionSpend([result], ASSUMED_RUN_USD), durationMs: s.durationMs, finishedAt: new Date().toISOString(),
  };
  appendJsonl(join(out, 'runs.jsonl'), rec);
  return rec;
}

const readEvents = (file) => (existsSync(file) ? parseStream(readFileSync(file, 'utf8')) : []);
const readTranscript = (rundir) => readEvents(join(rundir, 'transcript.jsonl'));

const line = (r) => {
  const g = r.grade;
  const detail = g ? ` delegated=${g.delegated} accepted=${g.accepted} suite=${g.suite} builders=${JSON.stringify(g.builders)} lines=${JSON.stringify(g.lines)} problems=${JSON.stringify(g.problems)}` : ` (${r.notEvaluableWhy})`;
  return `${r.runId} ${r.requestedModel} ${r.state} ${r.arm} ${r.outcome}${detail} $${r.spendUsd.toFixed(3)}`;
};

const cell = (rows, state, arm, models) => rows.filter((r) => r.state === state && r.arm === arm && models.includes(r.requestedModel));
const count = (rows, f) => rows.filter(f).length;
const mean = (rows, k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0) / rows.length;

/** Counts per model, task and arm, then the build task's PASS rate per arm over `models` pooled. */
function summarize(rows, models) {
  for (const model of models) {
    for (const state of STATES) {
      for (const arm of ARMS) {
        const rs = cell(rows, state, arm, [model]);
        if (!rs.length) continue;
        const graded = rs.filter((r) => r.grade);
        const n = (f) => count(graded, (r) => f(r.grade));
        console.log(`${model} ${state} ${arm}: launched ${rs.length}; PASS ${count(rs, (r) => r.outcome === 'PASS')}, FAIL ${count(rs, (r) => r.outcome === 'FAIL')}, NOT EVALUABLE ${count(rs, (r) => r.outcome === 'NOT EVALUABLE')}`);
        console.log(`  of ${graded.length} graded: delegated ${n((g) => g.delegated)}, accepted ${n((g) => g.accepted)}, any builder ${n((g) => g.builders.length)}, all six brief sections ${n((g) => g.brief?.allSix)}, agents wrote more lines than the session ${n((g) => g.lines.agents > g.lines.session)}, runs with a problem after the build ${n((g) => g.problems.length)} (sent back to a builder ${n((g) => g.problems.some((p) => p.handledBy === 'builder'))}); mean $${mean(rs, 'spendUsd').toFixed(2)}, ${mean(rs, 'turns').toFixed(1)} turns`);
      }
    }
  }
  const [before, shipped] = ARMS.map((arm) => {
    const rs = cell(rows, 'build', arm, models);
    const of = count(rs, (r) => r.grade);
    const pass = count(rs, (r) => r.outcome === 'PASS');
    return { rate: of ? (100 * pass) / of : null, text: `${arm} ${pass}/${of}` };
  });
  const lead = before.rate === null || shipped.rate === null ? 'not measured' : `${(shipped.rate - before.rate).toFixed(1)} points`;
  console.log(`build pooled over ${models.join(', ')}: ${shipped.text}, ${before.text}; shipped minus before ${lead}`);
}

/** `report`, or with `again` `regrade`: every row read again from its stored trace; runs.jsonl is not written. */
function report(out, modelList, again) {
  const all = readJsonl(join(out, 'runs.jsonl'));
  const rows = again ? all.map((r) => {
    const dir = join(out, 'runs', r.runId);
    return { ...r, ...gradeRun({ events: readEvents(join(dir, 'trace.jsonl')), transcript: readTranscript(dir), state: r.state, arm: r.arm, why: r.turn === 'completed' ? null : r.notEvaluableWhy, acceptance: r.acceptance }) };
  }) : all;
  if (again) for (const r of rows) console.log(`${r.probe ? 'probe ' : ''}${line(r)}`);
  summarize(rows.filter((r) => !r.probe), listOption(modelList, MODELS, 'models', USAGE));
  if (again) console.log(`regraded ${rows.length} rows (${count(rows, (r) => r.outcome !== all.find((x) => x.runId === r.runId).outcome)} changed outcome); runs.jsonl left as it was`);
  console.log(`total spend $${totalSpend(out).toFixed(2)}, probes included`);
  return 0;
}

/** The two arms' built plugin copies, compared file by file. */
function showArms() {
  const dir = mkdtempSync(join(tmpdir(), 'delegation-arms-'));
  try {
    for (const arm of ARMS) buildArm(join(dir, arm), arm);
    process.stdout.write(spawnSync('diff', ['-r', ...ARMS], { cwd: dir, encoding: 'utf8' }).stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return 0;
}

const USAGE = `usage: delegation-trial.mjs <controls|show-arms|probe|run|report|regrade> [options]
  controls                     grade hand-built traces and run the hidden checks on unsolved and solved fixtures; exit 1
                               unless each lands as expected
  show-arms                    build both arms' plugin copies in a temp folder and print how they differ
  probe --out <dir> --model <id> --state <s> [--arm shipped] [--max-total-usd 15]
                               one run, recorded with probe: true
  run --out <dir> --model <id> [--runs 10] [--arms before,shipped] [--states build,small-fix] [--concurrency 2]
      [--max-total-usd 60] [--seed N] [--dry-run]
                               every state x arm x run in one shuffled batch; stops launching once recorded spend
                               reaches the cap. Rerunning resumes the runs missing for that model.
  report --out <dir> [--models a,b]
                               counts per model, state and arm, and the build task's PASS rates pooled over the models
  regrade --out <dir> [--models a,b]
                               the same from the stored traces, read with the current grader
Models: ${MODELS.join(', ')} (the registered plan runs no other).
<dir> must be outside any git repo, your home directory and Claude Code's temp root (/tmp/claude-<uid>).
Env: ABLATION_CLAUDE_BIN names the binary (default claude).`;

const refuse = (why) => {
  process.stderr.write(`${why}\n${USAGE}\n`);
  return 2;
};

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === '--help') return console.log(USAGE), 0;
  if (cmd === 'controls') return controls();
  if (cmd === 'show-arms') return showArms();
  if (!['probe', 'run', 'report', 'regrade'].includes(cmd)) return refuse(`unknown command ${cmd}`);
  const opts = parseCli(rest, {
    out: { type: 'string' }, arm: { type: 'string' }, state: { type: 'string' }, arms: { type: 'string' }, states: { type: 'string' },
    runs: { type: 'string', numeric: true }, model: { type: 'string' }, models: { type: 'string' }, concurrency: { type: 'string', numeric: true },
    'max-total-usd': { type: 'string', numeric: true }, seed: { type: 'string', numeric: true }, 'dry-run': { type: 'boolean' },
  }, USAGE);
  if (!opts.out) return refuse('--out is required');
  const out = assertNativeLoadOut(opts.out);
  if (cmd === 'report' || cmd === 'regrade') return report(out, opts.models, cmd === 'regrade');
  const { model } = opts;
  if (!MODELS.includes(model)) return refuse(`--model must be one of ${MODELS.join(', ')}`);
  if (cmd === 'probe') {
    const arm = opts.arm ?? 'shipped';
    if (!ARMS.includes(arm) || !STATES.includes(opts.state)) return refuse(`--state (${STATES.join(', ')}) is required, and --arm is one of ${ARMS.join(', ')}`);
    mkdirSync(out, { recursive: true });
    if (totalSpend(out) >= (opts['max-total-usd'] ?? 15)) return console.log('BUDGET STOP'), 3;
    const unit = { runId: randomBytes(5).toString('hex'), state: opts.state, arm };
    const r = await execute({ out, unit, model, runIds: [unit.runId], probe: true });
    console.log(`${line(r)}\n  turn ${r.turn}, model ${r.model}, arrived ${JSON.stringify(r.arrived)}, cost by model ${JSON.stringify(r.modelUsage)}`);
    return 0;
  }
  const maxTotal = opts['max-total-usd'] ?? 60;
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const order = planRuns({
    rows: readJsonl(join(out, 'runs.jsonl')), states: listOption(opts.states, STATES, 'states', USAGE), arms: listOption(opts.arms, ARMS, 'arms', USAGE),
    model, runs: opts.runs ?? 10, seed, newId: () => randomBytes(5).toString('hex'),
  });
  console.log(`${order.length} runs to launch, model ${model}, seed ${seed}, cap $${maxTotal}`);
  if (opts['dry-run']) {
    for (const u of order) console.log(`  ${u.runId} ${u.state} ${u.arm}`);
    return 0;
  }
  mkdirSync(out, { recursive: true });
  const runIds = order.map((u) => u.runId);
  const stopped = await runBatch({ out, order, maxTotal, concurrency: opts.concurrency ?? 2, execute: (unit) => execute({ out, unit, model, runIds }), line });
  console.log(`spend $${totalSpend(out).toFixed(2)} of $${maxTotal}${stopped ? '; BUDGET STOP, runs not launched remain' : ''}`);
  return stopped ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
