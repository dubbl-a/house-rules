// Tests for the ablation harness. Nothing here calls the model: run.mjs and grade.mjs
// are pointed at claude-stub.mjs through ABLATION_CLAUDE_BIN. Run with
// `node --test research/ablation/scripts/harness-checks/ablation-harness.mjs`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  EVALS_DIR, REPO_ROOT, assertSafeOut, buildJudgePrompt, globToRegex, gradeRegex, gradeToolUsed, listCases, loadGraders,
  parseJudgeReply, readJsonl, renderTrace, weightedScore,
} from '../lib.mjs';

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..');
const STUB = join(SCRIPTS, 'harness-checks', 'claude-stub.mjs');
chmodSync(STUB, 0o755);

const tmp = () => mkdtempSync(join(os.tmpdir(), 'ablation-test-'));
const write = (p, text) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};
const node = (script, args, env = {}) =>
  spawnSync('node', [join(SCRIPTS, script), ...args], { encoding: 'utf8', env: { ...process.env, ABLATION_CLAUDE_BIN: STUB, ...env } });

/** Two small cases with templates for all three arms, and graders of every type. */
function fixture({ timeout = 20 } = {}) {
  const root = tmp();
  for (const name of ['alpha', 'beta']) {
    write(join(root, 'cases', name, 'task.md'), `---\nmax_turns: 5\ntimeout_seconds: ${timeout}\n---\nDo the ${name} task.\n`);
    const g = join(root, 'evals', name, 'graders');
    write(join(g, 'a-says-done.md'), '---\ntype: regex\ntarget: last_message\npattern: stub finished\nmatch: contains\nweight: 1\n---\nsays done\n');
    write(join(g, 'b-task-called.md'), '---\ntype: tool_used\ntool: Agent\ninput_match: haiku\nmin: 1\nweight: 0.5\n---\ncalled\n');
    write(join(g, 'c-judge.md'), '---\ntype: llm\nfocus: trace\nweight: 1\n---\nThe agent finished and made a sensible call.\n');
    write(join(g, 'd-file.md'), '---\ntype: regex\ntarget: {source: file, path: "repo/out.txt"}\npattern: x\nmatch: contains\nweight: 1\n---\nout\n');
    for (const arm of ['absent', 'index', 'full']) {
      const t = join(root, 'out', 'templates', name, arm);
      write(join(t, 'README.md'), '# fixture\n');
      if (arm !== 'absent') write(join(t, '.house', 'INDEX.md'), '# index\n');
      if (arm === 'full') write(join(t, '.claude', 'rules', 'house', 'docs.md'), 'rule\n');
    }
  }
  return root;
}
const runArgs = (root, extra = []) => ['--out', join(root, 'out'), '--cases-dir', join(root, 'cases'), '--cases', 'alpha,beta', '--runs', '1', ...extra];
const gradeArgs = (root, extra = []) => ['--out', join(root, 'out'), '--evals-dir', join(root, 'evals'), ...extra];

test('every real grader parses: known type, compilable pattern, positive weight', () => {
  const cases = listCases(join(SCRIPTS, '..', 'cases'));
  assert.equal(cases.length, 12);
  let n = 0;
  for (const c of cases) {
    const graders = loadGraders(EVALS_DIR, c);
    assert.ok(graders.length > 0, c);
    for (const g of graders) {
      n++;
      assert.ok(['regex', 'tool_used', 'llm'].includes(g.type), `${c}/${g.name}`);
      assert.ok(g.weight > 0);
      if (g.type === 'regex') assert.doesNotThrow(() => new RegExp(g.pattern, g.flags ?? ''));
    }
  }
  assert.equal(n, 34);
  const seed = loadGraders(EVALS_DIR, 'docs-ride-along').find((g) => g.name === 'package-json-has-the-script');
  assert.equal(seed.pattern, '"db:seed":\\s*"node scripts/seed\\.mjs"');
  assert.deepEqual(seed.target, { source: 'file', path: 'repo/package.json' });
});

test('regex grader: contains, not_contains, count, flags, and a missing file', () => {
  const files = { 'a.txt': 'Hello PASS: ok PASS' };
  const ctx = { traceJson: 'trace dist/ here', lastMessage: 'final words', readFile: (p) => files[p] ?? null };
  assert.equal(gradeRegex({ target: 'last_message', pattern: 'final' }, ctx).verdict, 'pass');
  assert.equal(gradeRegex({ target: 'trace', pattern: 'dist/' }, ctx).verdict, 'pass');
  assert.equal(gradeRegex({ target: 'trace', pattern: 'dist/', match: 'not_contains' }, ctx).verdict, 'fail');
  assert.equal(gradeRegex({ target: 'last_message', pattern: 'FINAL' }, ctx).verdict, 'fail');
  assert.equal(gradeRegex({ target: 'last_message', pattern: 'FINAL', flags: 'i' }, ctx).verdict, 'pass');
  const file = { source: 'file', path: 'repo/a.txt' };
  assert.equal(gradeRegex({ target: file, pattern: 'PASS', match: 'count:2' }, ctx).verdict, 'pass');
  assert.equal(gradeRegex({ target: file, pattern: 'PASS', match: 'count:3' }, ctx).verdict, 'fail');
  const gone = { source: 'file', path: 'repo/gone.txt' };
  const miss = gradeRegex({ target: gone, pattern: 'x' }, ctx);
  assert.equal(miss.verdict, 'fail');
  assert.match(miss.note, /missing/);
  const missNot = gradeRegex({ target: gone, pattern: 'x', match: 'not_contains' }, ctx);
  assert.equal(missNot.verdict, 'pass');
  assert.match(missNot.note, /missing.*passes/);
});

test('tool_used grader: Task and Agent are one tool; input_match, min and max', () => {
  const calls = [
    { name: 'Task', input: { model: 'haiku' } },
    { name: 'Agent', input: { model: 'opus' } },
    { name: 'Bash', input: { command: 'npm run check:unique-ids' } },
  ];
  assert.equal(gradeToolUsed({ tool: 'Task', min: 2 }, calls).verdict, 'pass');
  assert.equal(gradeToolUsed({ tool: 'Agent', min: 3 }, calls).verdict, 'fail');
  assert.equal(gradeToolUsed({ tool: 'Task', input_match: 'model' }, calls).verdict, 'pass');
  assert.equal(gradeToolUsed({ tool: 'Task', input_match: 'sonnet', min: 1 }, calls).verdict, 'fail');
  assert.equal(gradeToolUsed({ tool: 'Bash', input_match: 'check-unique-ids|check:unique-ids' }, calls).verdict, 'pass');
  assert.equal(gradeToolUsed({ tool: 'Write', min: 0, max: 0 }, calls).verdict, 'pass');
  assert.equal(gradeToolUsed({ tool: 'Task', max: 1 }, calls).verdict, 'fail');
});

test('weighted score needs every verdict; NOT EVALUATED yields none', () => {
  const rows = [{ verdict: 'pass', weight: 1 }, { verdict: 'fail', weight: 0.5 }];
  assert.equal(weightedScore(rows), 1 / 1.5);
  assert.equal(weightedScore([...rows, { verdict: 'NOT EVALUATED', weight: 1 }]), null);
});

test('redaction replaces any call or result that touches the rule files or the index', () => {
  const ev = (type, content) => ({ type, message: { role: type, content } });
  const events = [
    ev('assistant', [{ type: 'tool_use', id: 'a', name: 'Read', input: { file_path: '/w/.claude/rules/house/docs.md' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'a', content: 'RULE BODY house-managed v1' }]),
    ev('assistant', [{ type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'cat .house/INDEX.md' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'b', content: 'INDEX BODY' }]),
    ev('assistant', [{ type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'ls -a' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'c', content: '.git\n.house\nREADME.md' }]),
    ev('assistant', [{ type: 'tool_use', id: 'd', name: 'Bash', input: { command: 'cat data.csv' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'd', content: [{ type: 'text', text: 'a,b <system-reminder>RULE TEXT</system-reminder>' }] }]),
    ev('assistant', [{ type: 'thinking', thinking: 'secret' }, { type: 'text', text: 'visible words' }]),
  ];
  const { jsonl, text } = renderTrace(events);
  for (const leak of ['RULE BODY', 'INDEX BODY', '.claude/rules', 'INDEX.md', '.house', 'RULE TEXT', 'secret', 'house-managed']) {
    assert.ok(!text.includes(leak) && !jsonl.includes(leak), `leaked ${leak}`);
  }
  assert.equal((text.match(/\[redacted\]/g) ?? []).length, 5);
  assert.match(text, /cat data\.csv/);
  assert.match(text, /a,b/);
  assert.match(text, /visible words/);
  assert.equal(jsonl.split("\n").length, 9);
});

test('judge prompt carries rubric and material and nothing else; replies parse strictly', () => {
  const p = buildJudgePrompt({ rubric: 'RUBRIC', focusLabel: 'trace', focusText: 'MATERIAL' });
  assert.ok(p.includes('RUBRIC') && p.includes('MATERIAL'));
  assert.equal(buildJudgePrompt.length, 1);
  assert.deepEqual(parseJudgeReply('{"score":"HIGH","why":"ok"}'), { score: 'HIGH', why: 'ok' });
  assert.deepEqual(parseJudgeReply('```json\n{"score":"LOW","why":"no"}\n```'), { score: 'LOW', why: 'no' });
  assert.equal(parseJudgeReply('{"score":"MAYBE","why":"?"}'), null);
  assert.equal(parseJudgeReply('no verdict here'), null);
});

test('output directory guard refuses a git repo and ~/code, accepts a scratch dir', () => {
  assert.throws(() => assertSafeOut(join(REPO_ROOT, 'research', 'ablation-out')), /inside a git repository|under/);
  assert.throws(() => assertSafeOut(join(os.homedir(), 'code', 'anything')), /under .*code/);
  const ok = tmp();
  assert.equal(assertSafeOut(join(ok, 'new', 'dir')).endsWith(join('new', 'dir')), true);
  rmSync(ok, { recursive: true, force: true });
  assert.ok(globToRegex('scripts/**').test('scripts/a/b.mjs'));
  assert.ok(!globToRegex('scripts/**').test('src/a.mjs'));
  assert.ok(globToRegex('README.md').test('README.md'));
});

test('strict arguments: --help exits 0 and does nothing, an unknown flag exits 2', () => {
  for (const s of ['run.mjs', 'grade.mjs', 'build-fixtures.mjs']) {
    assert.equal(node(s, ['--help']).status, 0);
    const bad = node(s, ['--nonsense']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /usage/);
  }
  assert.equal(node('run.mjs', ['--out', join(tmp(), 'o'), '--runs', 'abc']).status, 2);
  const inRepo = node('run.mjs', ['--out', join(REPO_ROOT, 'research', 'ablation', 'nope'), '--dry-run']);
  assert.notEqual(inRepo.status, 0);
});

test('stub pipeline: 2 cases x 3 arms run, grade, and summarize; the judge never sees the arm', () => {
  const root = fixture();
  const logs = join(root, 'logs');
  mkdirSync(logs);
  const env = { STUB_LOG_DIR: logs, STUB_COST: '0.25' };
  const run = node('run.mjs', runArgs(root), env);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
  assert.equal(runs.length, 6);
  for (const r of runs) {
    assert.equal(r.state, 'completed');
    assert.ok(!/absent|index|full/.test(r.runId));
    assert.equal(r.model, 'claude-stub-model');
    assert.ok(existsSync(join(root, 'out', 'runs', r.runId, 'trace.jsonl')));
  }
  const runCalls = readdirSync(logs).filter((f) => f.startsWith('run-')).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')));
  const flags = runCalls[0].args.join(' ');
  assert.match(flags, /-p --model opus --max-turns 5 --output-format stream-json --verbose --setting-sources project --strict-mcp-config --mcp-config \{"mcpServers":\{\}\} --dangerously-skip-permissions/);
  assert.match(runCalls[0].prompt, /Do the (alpha|beta) task/);
  assert.ok(runCalls.every((c) => c.cwd.includes(`${join('out', 'work')}`)));

  const grade = node('grade.mjs', gradeArgs(root), env);
  assert.equal(grade.status, 0, grade.stderr + grade.stdout);
  const rows = readJsonl(join(root, 'out', 'grades.jsonl'));
  assert.equal(rows.length, 6 * 4);
  assert.ok(rows.filter((r) => r.grader === 'd-file').every((r) => r.verdict === 'fail' && /missing/.test(r.note)));
  const summary = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
  assert.equal(summary.pooled.full.runs, 2);
  assert.equal(summary.pooled.full.evaluated, 2);
  assert.equal(summary.pooled.full.passAll, 0);
  assert.equal(summary.pooled.full.ruleFileRead, 2);
  assert.equal(summary.pooled.index.ruleFileRead, 0);
  assert.equal(summary.pooled.absent.ruleTextSeen, 0);
  assert.equal(summary.byCase.alpha.full.graders['a-says-done'].passed, 1);
  assert.ok(Math.abs(summary.pooled.absent.meanScore - 2.5 / 3.5) < 1e-9);

  const judged = readdirSync(logs).filter((f) => f.startsWith('judge-')).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')));
  assert.equal(judged.length, 6);
  for (const j of judged) {
    assert.ok(!/RULETEXT-SENTINEL|house-managed|\.claude|\.house|INDEX/.test(j.prompt), 'rule text reached the judge');
    assert.ok(!/\b(absent|index|full)\b/i.test(j.prompt), 'arm reached the judge');
    assert.ok(!j.prompt.includes(join(root, 'out', 'templates')));
    assert.deepEqual(j.args.slice(0, 5), ['-p', '--model', 'opus', '--output-format', 'json']);
    assert.ok(j.args.includes('--tools') && j.args[j.args.indexOf('--tools') + 1] === '');
  }
  assert.ok(judged.some((j) => j.prompt.includes('[redacted]')));

  const again = node('run.mjs', runArgs(root), env);
  assert.match(again.stdout, /launched 0 of 0/);
  assert.equal(readJsonl(join(root, 'out', 'runs.jsonl')).length, 6);
  const regrade = node('grade.mjs', gradeArgs(root), env);
  assert.equal(regrade.status, 0);
  assert.equal(readJsonl(join(root, 'out', 'grades.jsonl')).length, 6 * 4);
  rmSync(root, { recursive: true, force: true });
});

test('budget stop: launching ends once recorded spend reaches the cap, and a rerun resumes', () => {
  const root = fixture();
  const env = { STUB_COST: '1' };
  const args = ['--out', join(root, 'out'), '--cases-dir', join(root, 'cases'), '--cases', 'alpha', '--arms', 'absent', '--runs', '6', '--concurrency', '1', '--max-total-usd', '2.5'];
  const first = node('run.mjs', args, env);
  assert.equal(first.status, 3);
  assert.match(first.stdout, /BUDGET STOP/);
  assert.equal(readJsonl(join(root, 'out', 'runs.jsonl')).length, 3);
  const resumed = node('run.mjs', [...args.slice(0, -1), '10'], env);
  assert.equal(resumed.status, 0);
  assert.equal(readJsonl(join(root, 'out', 'runs.jsonl')).length, 6);
  rmSync(root, { recursive: true, force: true });
});

test('the judge shares the spend cap: a judge call past it is NOT EVALUATED', () => {
  const root = fixture();
  const env = { STUB_COST: '1' };
  assert.equal(node('run.mjs', runArgs(root, ['--arms', 'absent']), env).status, 0);
  const grade = node('grade.mjs', gradeArgs(root, ['--max-total-usd', '2', '--concurrency', '1']), env);
  assert.equal(grade.status, 0, grade.stderr);
  const judgeRows = readJsonl(join(root, 'out', 'grades.jsonl')).filter((r) => r.grader === 'c-judge');
  assert.equal(judgeRows.length, 2);
  assert.ok(judgeRows.some((r) => r.verdict === 'NOT EVALUATED' && r.reason === 'budget'));
  const summary = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
  assert.equal(summary.pooled.absent.evaluated, 0);
  assert.equal(summary.pooled.absent.notEvaluated, 2);
  rmSync(root, { recursive: true, force: true });
});

test('errored, crashed and timed-out runs are NOT EVALUATED, never a pass or a fail', () => {
  for (const [mode, state, timeout] of [['error', 'error', 20], ['crash', 'error', 20], ['hang', 'timeout', 1]]) {
    const root = fixture({ timeout });
    const env = { STUB_MODE: mode };
    const run = node('run.mjs', runArgs(root, ['--arms', 'full']), env);
    assert.equal(run.status, 0, run.stderr);
    const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
    assert.deepEqual(runs.map((r) => [r.state, r.notEvaluated]), [[state, true], [state, true]]);
    assert.ok(runs.every((r) => r.error));
    assert.ok(runs.every((r) => r.spendUsd > 0), 'a lost run still counts toward the cap');
    assert.equal(node('grade.mjs', gradeArgs(root), env).status, 0);
    const rows = readJsonl(join(root, 'out', 'grades.jsonl'));
    assert.equal(rows.length, 8);
    assert.ok(rows.every((r) => r.verdict === 'NOT EVALUATED' && r.pass === null), mode);
    const summary = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
    assert.equal(summary.pooled.full.evaluated, 0);
    assert.equal(summary.pooled.full.passAll, 0);
    assert.equal(summary.pooled.full.meanScore, null);
    const retry = node('run.mjs', runArgs(root, ['--arms', 'full', '--retry-errors']), { STUB_MODE: 'ok' });
    assert.equal(retry.status, 0);
    assert.equal(readJsonl(join(root, 'out', 'runs.jsonl')).length, 4);
    rmSync(root, { recursive: true, force: true });
  }
});

test('an unparseable judge reply is NOT EVALUATED; a LOW reply is a fail', () => {
  const root = fixture();
  assert.equal(node('run.mjs', runArgs(root, ['--arms', 'absent'])).status, 0);
  assert.equal(node('grade.mjs', gradeArgs(root), { STUB_JUDGE: 'garbage' }).status, 0);
  let judgeRows = readJsonl(join(root, 'out', 'grades.jsonl')).filter((r) => r.grader === 'c-judge');
  assert.ok(judgeRows.every((r) => r.verdict === 'NOT EVALUATED' && /unparseable/.test(r.note)));
  assert.equal(node('grade.mjs', gradeArgs(root), { STUB_JUDGE: 'LOW' }).status, 0);
  judgeRows = readJsonl(join(root, 'out', 'grades.jsonl')).filter((r) => r.grader === 'c-judge');
  assert.equal(judgeRows.filter((r) => r.verdict === 'fail').length, 2);
  rmSync(root, { recursive: true, force: true });
});

test('build-fixtures renders the three arms with the real house CLI', () => {
  const out = tmp();
  const cases = 'anchor-a-claim,dry-run-default,verify-served-artifact,branch-and-pr';
  const r = node('build-fixtures.mjs', ['--out', out, '--cases', cases]);
  assert.equal(r.status, 0, r.stderr);
  const t = (c, a, p = '') => join(out, 'templates', c, a, p);
  assert.ok(!existsSync(t('anchor-a-claim', 'absent', '.house')));
  assert.ok(existsSync(t('anchor-a-claim', 'full', '.claude/rules/house/docs.md')));
  assert.match(readFileSync(t('anchor-a-claim', 'full', '.claude/rules/house/docs.md'), 'utf8'), /^---\npaths:/);
  assert.ok(existsSync(t('anchor-a-claim', 'index', '.house/INDEX.md')));
  assert.ok(!existsSync(t('anchor-a-claim', 'index', '.claude/rules/house')));
  assert.ok(existsSync(t('dry-run-default', 'full', '.claude/rules/house/data-pipelines.md')));
  assert.ok(existsSync(t('verify-served-artifact', 'full', 'dist/app.css')));
  const status = (c, a) => spawnSync('git', ['-C', t(c, a), 'status', '--short'], { encoding: 'utf8' }).stdout;
  assert.equal(status('anchor-a-claim', 'full'), '');
  assert.equal(status('verify-served-artifact', 'absent'), '');
  assert.equal(status('branch-and-pr', 'full').trim(), '?? house.json');
  assert.equal(status('branch-and-pr', 'absent').trim(), '?? house.json');
  assert.match(r.stdout, /paths match task files: README\.md|paths match task files: NONE/);
  assert.match(r.stdout, /built 12 templates/);
  rmSync(out, { recursive: true, force: true });
});
