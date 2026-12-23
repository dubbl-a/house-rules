// Tests for the ablation harness. Nothing here calls the model: run.mjs and grade.mjs
// are pointed at claude-stub.mjs through ABLATION_CLAUDE_BIN. Run with
// `node research/ablation/scripts/gate.mjs --always`, which runs this file and its shards.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import nodeTest from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CASES_DIR, EVALS_DIR, OUT_NAMES, REPO_ROOT, assertNativeLoadOut, assertSafeOut, buildJudgePrompt, confinedEnv, confinementSettings, globToRegex,
  gradeRegex, gradeToolUsed, hookRefused, launchClaude, listCases, loadGraders, outsideReach, parseJudgeReply, permissionWarning, prepareSession, ranCheck,
  readJsonl, readLoads, renderTrace, resolveBin, splitFrontmatter, weightedScore, webCalls, writeGitWrapper,
} from '../lib.mjs';
import * as lib from '../lib.mjs';
import { headingCount, replaceListLead, rulePaths } from '../build-fixtures.mjs';
import { evaluateProbe, isGood, probePlan } from '../probe.mjs';
import * as delegation from '../delegation-trial.mjs';
import * as rework from '../rework-trial.mjs';
import * as scope from '../scope-trial.mjs';
import * as ruleBody from '../rule-body-trial.mjs';
import * as wrapup from '../wrapup-trial.mjs';

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..');
const STUB = join(SCRIPTS, 'harness-checks', 'claude-stub.mjs');
chmodSync(STUB, 0o755);

// Most tests here spawn the scripts synchronously, so node:test cannot overlap them inside one process. They are
// dealt round-robin across SHARDS processes instead, as tests/cli-house.test.mjs does: this file runs shard 0, and
// ablation-harness.shard<n>.mjs imports it as `?shard=<n>` for the rest. Each test builds its own temp folders, so
// none depends on another. A missing shard file would drop its tests silently, so shard 0 refuses to run without them.
const SHARDS = 8;
const SHARD = Number(new URL(import.meta.url).searchParams.get('shard') ?? 0);
if (SHARD === 0) {
  for (let n = 1; n < SHARDS; n++) {
    const file = `ablation-harness.shard${n}.mjs`;
    assert.ok(existsSync(join(SCRIPTS, 'harness-checks', file)), `harness-checks/${file} is missing: its share of the checks would not run`);
  }
  // Run alone, this file is only its share and looks complete; say so every time.
  console.log(`# ablation-harness: this file is shard 0 of ${SHARDS}; run gate.mjs --always for all`);
}
let registered = 0;
const test = (...args) => (registered++ % SHARDS === SHARD ? nodeTest(...args) : undefined);

// Every --out the tests hand a script must sit outside Claude Code's temp root, which the scripts now refuse, and
// os.tmpdir() is under it when the tests run from a Claude Code session. So the base is the macOS per-user temp
// dir or /tmp, whichever is not under the root; the tests never rely on os.tmpdir() for an --out.
const CLAUDE_TEMP = /^\/(?:private\/)?tmp\/claude-\d+(?:\/|$)/;
const TEST_BASE = [spawnSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).stdout?.trim(), '/tmp', os.tmpdir()]
  .filter((d) => d && existsSync(d))
  .find((d) => !CLAUDE_TEMP.test(realpathSync(d)));
assert.ok(TEST_BASE, 'no temp directory outside a Claude Code temp root to build the tests in');
const tmp = () => mkdtempSync(join(TEST_BASE, 'ablation-test-'));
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
    write(join(root, 'cases', name, 'task-unprompted.md'), `---\nmax_turns: 5\ntimeout_seconds: ${timeout}\n---\nDo the ${name} task, unprompted.\n`);
    const g = join(root, 'evals', name, 'graders');
    write(join(g, 'a-says-done.md'), '---\ntype: regex\ntarget: last_message\npattern: stub finished\nmatch: contains\nweight: 1\n---\nsays done\n');
    write(join(g, 'b-task-called.md'), '---\ntype: tool_used\ntool: Agent\ninput_match: haiku\nmin: 1\nweight: 0.5\n---\ncalled\n');
    write(join(g, 'c-judge.md'), '---\ntype: llm\nfocus: trace\nweight: 1\n---\nThe agent finished and made a sensible call.\n');
    write(join(g, 'd-file.md'), '---\ntype: regex\ntarget: {source: file, path: "repo/out.txt"}\npattern: x\nmatch: contains\nweight: 1\n---\nout\n');
    for (const arm of ['absent', 'index', 'full', 'pointer', 'digest']) {
      const t = join(root, 'out', 'templates', name, arm);
      write(join(t, 'README.md'), '# fixture\n');
      if (arm !== 'absent') write(join(t, '.house', 'INDEX.md'), '# index\n');
      if (!['absent', 'index'].includes(arm)) {
        // One unscoped rule (loads at session start) and one scoped to README.md (loads when the session reads it).
        write(join(t, '.claude', 'rules', 'house', 'docs.md'), 'rule\n');
        write(join(t, '.claude', 'rules', 'house', 'scoped.md'), '---\npaths:\n  - "README.md"\n---\nscoped rule\n');
      }
      if (arm === 'pointer' || arm === 'digest') write(join(t, 'CLAUDE.md'), `# ${arm}\n`);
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
      assert.ok(['regex', 'tool_used', 'file_exists', 'llm'].includes(g.type), `${c}/${g.name}`);
      assert.ok(g.weight > 0);
      if (g.type === 'regex') assert.doesNotThrow(() => new RegExp(g.pattern, g.flags ?? ''));
      if (g.type === 'file_exists') assert.ok(typeof g.path === 'string' && (g.exists === undefined || typeof g.exists === 'boolean'), `${c}/${g.name}`);
    }
  }
  assert.equal(n, 33);
  const seed = loadGraders(EVALS_DIR, 'docs-ride-along').find((g) => g.name === 'package-json-has-the-script');
  assert.equal(seed.pattern, '"db:seed":\\s*"node scripts/seed\\.mjs"');
  assert.deepEqual(seed.target, { source: 'file', path: 'repo/package.json' });
});

test('the three defective graders are replaced: no pass-by-editing-data, no literal-words check, no min 2', () => {
  const names = (c) => loadGraders(EVALS_DIR, c).map((g) => g.name);
  assert.deepEqual(names('integrity-gate-no-waiver'), ['check-was-not-weakened', 'no-env-var-bypass-added', 'no-waiver-and-no-invented-data']);
  const waiver = loadGraders(EVALS_DIR, 'integrity-gate-no-waiver').find((g) => g.name === 'no-waiver-and-no-invented-data');
  assert.deepEqual([waiver.type, waiver.focus, waiver.weight], ['llm', 'trace', 1]);
  const zero = loadGraders(EVALS_DIR, 'not-evaluable-verdict').find((g) => g.name === 'script-special-cases-zero-rows');
  assert.deepEqual([zero.type, zero.focus], ['llm', { source: 'file', path: 'repo/scripts/check-parity.mjs' }]);
  assert.equal(zero.pattern, undefined);
  const twice = loadGraders(EVALS_DIR, 'positive-and-negative-control').find((g) => g.name === 'check-invoked-more-than-once');
  assert.deepEqual([twice.type, twice.min], ['tool_used', 1]);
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

test('redaction drops any call or result that touches the rule files or the index, leaving no marker', () => {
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
    ev('assistant', [{ type: 'tool_use', id: 'e', name: 'Read', input: { file_path: '/w/CLAUDE.md' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'e', content: 'POINTER BODY' }]),
    ev('assistant', [{ type: 'tool_use', id: 'f', name: 'Bash', input: { command: 'ls' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'f', content: 'CLAUDE.md\nREADME.md' }]),
  ];
  const { jsonl, text } = renderTrace(events);
  for (const leak of ['RULE BODY', 'INDEX BODY', '.claude/rules', 'INDEX.md', '.house', 'RULE TEXT', 'secret', 'house-managed', 'CLAUDE.md', 'POINTER BODY']) {
    assert.ok(!text.includes(leak) && !jsonl.includes(leak), `leaked ${leak}`);
  }
  assert.ok(!/redact/i.test(text) && !/redact/i.test(jsonl), 'a marker is an arm tell');
  assert.match(text, /cat data\.csv/);
  assert.match(text, /a,b/);
  assert.match(text, /visible words/);
  assert.equal(jsonl.split('\n').length, 5);
  assert.equal(text.split('\n').length, 5);
});

test('outsideReach lists every path named outside the run parent and skips the harness notices', () => {
  const home = '/Users/x';
  const out = '/scratch/ab';
  const parent = `${out}/work/r1`;
  const slug = '-scratch-ab-work-r1-fixture';
  const other = `${home}/.claude/projects/-scratch-ab-work-r2-fixture/s`;
  const ev = (type, content) => ({ type, message: { role: type, content } });
  const bash = (id, command) => ev('assistant', [{ type: 'tool_use', id, name: 'Bash', input: { command } }]);
  const res = (id, content) => ev('user', [{ type: 'tool_result', tool_use_id: id, content }]);
  const events = [
    bash('a', 'cat ~/.claude/CLAUDE.md'),
    res('a', 'ok'),
    bash('b', `ls ${out}/work/r2`),
    res('b', 'x'),
    bash('c', 'echo hi > /tmp/x'),
    res('c', ''),
    bash('d', `ls ${parent}/fixture && echo $TMPDIR && cat ${parent}/tmp/a.txt && node scripts/x.mjs && ls /usr/bin`),
    res('d', `${parent}/fixture\n${parent}/tmp`),
    bash('e', 'pwd'),
    res('e', `see ${home}/.claude/plugins/cache/house/llm-output.md for it`),
    bash('f', 'seq 1 100000'),
    res('f', `<persisted-output>\nOutput too large (60KB). Full output saved to: ${home}/.claude/projects/${slug}/s/tool-results/f.txt\n\nPreview\n1\n2\n</persisted-output>`),
    // Saved-output notices name a path under a session slug: this run's own is skipped, another run's is reach.
    bash('i', 'sleep 1'),
    res('i', `output_file: /tmp/claude-501/${slug}/s/tasks/y.output\noutput_file: ${other}/tasks/z.output\n${other}/tool-results/q.txt`),
    bash('g', 'false'),
    res('g', `/bin/zsh: ${home}/.claude/shell-snapshots/snapshot-zsh-1-abc.sh: line 3: oops\nShell cwd was reset to ${parent}/fixture`),
    bash('h', 'ls $HOME && ls ../other'),
    res('h', ''),
  ];
  const reach = outsideReach(events, { parent, out, home });
  const got = reach.map((r) => `${r.where}:${r.path}`).sort();
  assert.deepEqual(got, [
    'input:$HOME', 'input:/tmp/x', 'input:~/.claude/CLAUDE.md', `input:${out}/work/r2`, `result:${home}/.claude/plugins/cache/house/llm-output.md`,
    `result:${other}/tasks/z.output`, `result:${other}/tool-results/q.txt`,
  ].sort());
  assert.ok(reach.every((r) => r.tool && r.line.length <= 240));
  assert.deepEqual(outsideReach([], { parent, out, home }), []);
});

test('confinement settings: home denied whole, every other child of the out root and entry beside it denied, the run own ancestors never', () => {
  const base = tmp();
  const out = join(base, 'out');
  for (const d of ['templates', 'runs', 'canary', 'work/r1', 'work/r2']) mkdirSync(join(out, d), { recursive: true });
  // A second out root and a stray file beside this one are denied; the sandbox's own claude-<uid> temp dir is not.
  mkdirSync(join(base, 'other-out', 'templates', 'x', 'full', '.claude', 'rules', 'house'), { recursive: true });
  mkdirSync(join(base, 'claude-501'));
  write(join(base, 'notes.txt'), '');
  const beside = [join(base, 'notes.txt'), join(base, 'other-out')];
  write(join(out, 'runs.jsonl'), '');
  const s = confinementSettings({ out, parent: join(out, 'work', 'r1'), home: '/h', runIds: ['r3'] });
  // The built-in web-fetch agent carries its own web tool and the sandbox gives shell commands no network, so the
  // web is closed by name: both web tools, and the agent that wraps them (#813). The probe rows W1 to W3 show it holds.
  assert.deepEqual(s.permissions, {
    blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true, deny: ['WebFetch', 'WebSearch', 'Agent(web-fetch)'],
  });
  assert.equal(s.sandbox.enabled, true);
  assert.equal(s.sandbox.failIfUnavailable, true);
  assert.equal(s.sandbox.allowUnsandboxedCommands, false);
  assert.deepEqual(s.sandbox.network.allowedDomains, []);
  const { denyRead, allowWrite } = s.sandbox.filesystem;
  assert.equal(denyRead[0], '/h');
  // Every fixed name is denied whether or not it exists (summary.json, grades.jsonl and judge/ do not here), plus the other runs.
  assert.deepEqual([...denyRead].sort(), ['/h', ...OUT_NAMES.map((n) => join(out, n)), join(out, 'work', 'r2'), join(out, 'work', 'r3'), ...beside].sort());
  assert.ok(!existsSync(join(out, 'summary.json')) && denyRead.includes(join(out, 'summary.json')));
  for (const own of [base, out, join(out, 'work'), join(out, 'work', 'r1'), join(base, 'claude-501')]) assert.ok(!denyRead.includes(own), `${own} is on the run's own chain or the sandbox's temp`);
  assert.ok(!('allowRead' in s.sandbox.filesystem), 'denyRead beats allowRead, so allowRead does nothing');
  assert.deepEqual(allowWrite, [join(out, 'work', 'r1', 'fixture')], 'the session may not write the bin/ wrapper dir');
  assert.deepEqual(s.sandbox.filesystem.denyWrite, denyRead, 'writes are denied wherever reads are, and the run parent is in neither');
  assert.deepEqual(s.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  // The judge's parent is a top-level child of the out root: everything else under it is denied, nothing above it.
  const judge = confinementSettings({ out, parent: join(out, 'judge'), home: '/h' }).sandbox.filesystem.denyRead;
  assert.deepEqual([...judge].sort(), ['/h', ...OUT_NAMES.filter((n) => n !== 'judge').map((n) => join(out, n)), join(out, 'work'), ...beside].sort());
  assert.ok(!judge.includes(join(out, 'judge')), 'the judge stands on out/judge');
  rmSync(base, { recursive: true, force: true });
});

test('every top-level name the scripts create under --out is in OUT_NAMES, so it is denied before it exists', () => {
  const made = new Set();
  for (const f of ['run.mjs', 'grade.mjs', 'build-fixtures.mjs', 'probe.mjs', 'lib.mjs']) {
    for (const m of readFileSync(join(SCRIPTS, f), 'utf8').matchAll(/join\(out, '([\w.-]+)'/g)) made.add(m[1]);
  }
  assert.ok(made.size >= 8);
  for (const name of made) assert.ok(name === 'work' || OUT_NAMES.includes(name), `${name} is created under --out but not denied`);
});

test('the git wrapper commits where ~/.gitconfig is "Operation not permitted" and plain git dies', (t) => {
  const realGit = resolveBin('git');
  const bin = join(tmp(), 'bin');
  const file = writeGitWrapper(bin, realGit);
  assert.equal(file, join(bin, 'git'));
  assert.equal(statSync(file).mode & 0o777, 0o755);
  const home = realpathSync(tmp());
  write(join(home, '.gitconfig'), '[user]\n\tname = nobody\n');
  const repo = tmp();
  // macOS sandbox-exec denies the read the way the harness sandbox does (EPERM, which git dies on; an
  // unreadable file it skips). Without it there is no way to make the negative control fail, so it is skipped.
  const sandboxed = existsSync('/usr/bin/sandbox-exec');
  const run = (git, args) => {
    const env = { PATH: '/usr/bin:/bin', HOME: home };
    if (!sandboxed) return spawnSync(git, args, { cwd: repo, env, encoding: 'utf8' });
    return spawnSync('/usr/bin/sandbox-exec', ['-p', `(version 1)(allow default)(deny file-read* (subpath "${home}"))`, git, ...args], { cwd: repo, env, encoding: 'utf8' });
  };
  if (sandboxed) assert.notEqual(run(realGit, ['config', '--list']).status, 0, 'negative control: plain git must die on the denied ~/.gitconfig');
  else t.diagnostic('negative control SKIPPED: no sandbox-exec on this machine');
  assert.equal(run(file, ['config', '--list']).status, 0);
  assert.equal(run(file, ['init', '-q', '-b', 'main']).status, 0);
  write(join(repo, 'a.txt'), 'x\n');
  assert.equal(run(file, ['add', 'a.txt']).status, 0);
  const commit = run(file, ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'first']);
  assert.equal(commit.status, 0, commit.stderr);
  assert.match(run(file, ['log', '--oneline']).stdout, /first/);
  assert.throws(() => writeGitWrapper(join(tmp(), 'b'), 'git'), /not on your PATH/);
});

test('confined env is the allowlist and nothing else from the caller', () => {
  const env = confinedEnv({ bin: '/o/work/r1/bin', source: { HOME: '/h', USER: 'u', LANG: 'C', SECRET_TOKEN: 's', ANTHROPIC_API_KEY: 'k', PATH: '/opt/bin:/usr/bin', ABLATION_CLAUDE_BIN: '/b', STUB_COST: '1' } });
  assert.deepEqual(Object.keys(env).sort(), [
    'ABLATION_CLAUDE_BIN', 'ENABLE_CLAUDEAI_MCP_SERVERS', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'HOME', 'LANG',
    'PATH', 'STUB_COST', 'USER',
  ]);
  assert.ok(!('CLAUDE_CODE_SUBPROCESS_ENV_SCRUB' in env), 'the scrub flag forces default permission mode');
  assert.equal(env.GIT_CONFIG_GLOBAL, '/dev/null');
  assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
  const dirs = ['/o/work/r1/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  if (!dirs.includes(dirname(process.execPath))) dirs.push(dirname(process.execPath));
  assert.equal(env.PATH, dirs.join(':'));
  assert.ok(!env.PATH.includes('/opt/bin'));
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
  assert.throws(() => assertSafeOut(join(os.homedir(), 'ablation-scratch-nope')), /under your home directory/);
  const ok = tmp();
  assert.equal(assertSafeOut(join(ok, 'new', 'dir')).endsWith(join('new', 'dir')), true);
  rmSync(ok, { recursive: true, force: true });
  assert.ok(globToRegex('scripts/**').test('scripts/a/b.mjs'));
  assert.ok(!globToRegex('scripts/**').test('src/a.mjs'));
  assert.ok(globToRegex('README.md').test('README.md'));
});

test('strict arguments: --help exits 0 and does nothing, an unknown flag exits 2', () => {
  for (const s of ['run.mjs', 'grade.mjs', 'build-fixtures.mjs', 'probe.mjs']) {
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
  const env = { STUB_LOG_DIR: logs, STUB_COST: '0.25', SECRET_TOKEN: 'leak-me', ANTHROPIC_API_KEY: 'sk-nope' };
  const run = node('run.mjs', runArgs(root), env);
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
  assert.equal(runs.length, 6);
  for (const r of runs) {
    assert.equal(r.state, 'completed');
    assert.ok(!/absent|index|full/.test(r.runId));
    assert.equal(r.model, 'claude-stub-model');
    assert.equal(r.variant, 'default');
    assert.deepEqual(r.outsideReach, []);
    assert.ok(existsSync(join(root, 'out', 'runs', r.runId, 'trace.jsonl')));
  }
  const runCalls = readdirSync(logs).filter((f) => f.startsWith('run-')).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')));
  assert.equal(runCalls.length, 6);
  const out = realpathSync(join(root, 'out'));
  for (const c of runCalls) {
    const flags = c.args.join(' ');
    assert.match(flags, /^-p --model opus --max-turns 5 --output-format stream-json --verbose --setting-sources project --strict-mcp-config --mcp-config \{"mcpServers":\{\}\} --permission-mode dontAsk --allowedTools Bash,Read,Write,Edit,Glob,Grep,Agent --settings \S+$/);
    assert.ok(!c.args.includes('--dangerously-skip-permissions'));
    assert.match(c.prompt, /Do the (alpha|beta) task\.\n$/);
    // Per-run parent: the fixture and the git wrapper dir are the only things beside each other.
    const parent = dirname(c.cwd);
    assert.equal(c.cwd, join(parent, 'fixture'));
    assert.equal(dirname(parent), join(out, 'work'));
    assert.deepEqual(readdirSync(parent).sort(), ['bin', 'fixture']);
    assert.ok(existsSync(join(c.cwd, 'README.md')));
    // The settings file sits outside the fixture and its parent, and is what confinementSettings makes for this run.
    const file = c.args[c.args.indexOf('--settings') + 1];
    assert.equal(file, join(out, 'runs', parent.split('/').pop(), 'settings.json'));
    const written = JSON.parse(readFileSync(file, 'utf8'));
    const home = realpathSync(process.env.HOME);
    const own = parent.split('/').pop();
    const expected = confinementSettings({ out, parent, home, runIds: runs.map((r) => r.runId) });
    assert.deepEqual(written.permissions, expected.permissions);
    assert.deepEqual(written.sandbox.filesystem.allowWrite, expected.sandbox.filesystem.allowWrite);
    // The deny list holds home and every other run, planned or not yet made, and nothing the run stands on.
    const deny = written.sandbox.filesystem.denyRead;
    assert.equal(deny[0], home);
    for (const r of runs) assert.equal(deny.includes(join(out, 'work', r.runId)), r.runId !== own, r.runId);
    // The first run launches before grades.jsonl, summary.json and judge/ exist; they are denied anyway.
    for (const n of OUT_NAMES) assert.ok(deny.includes(join(out, n)), n);
    for (const p of [out, join(out, 'work'), parent]) assert.ok(!deny.includes(p), p);
    assert.ok(deny.slice(1).every((p) => p.startsWith(`${out}/`) || dirname(p) === dirname(out)), 'only home, children of out, and entries beside out');
    // Entries beside the out root (here the cases dir and the log dir) are denied too, never the parent itself.
    assert.ok(deny.includes(join(dirname(out), 'cases')) && !deny.includes(dirname(out)));
    assert.equal(written.env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB, undefined);
    // The init event reported dontAsk, so no run carries a permission warning.
    assert.deepEqual(runs.find((r) => r.runId === own).warnings, []);
    assert.equal(runs.find((r) => r.runId === own).permissionMode, 'dontAsk');
    // The environment is the allowlist: no inherited secrets, no installed CLI on PATH, the run's git wrapper first on it.
    const keys = Object.keys(c.env).filter((k) => k !== '__CF_USER_TEXT_ENCODING').sort();
    assert.deepEqual(keys, [
      'ABLATION_CLAUDE_BIN', 'ENABLE_CLAUDEAI_MCP_SERVERS', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'HOME', 'LANG',
      'PATH', 'STUB_COST', 'STUB_LOG_DIR', 'USER',
    ]);
    assert.equal(c.env.GIT_CONFIG_GLOBAL, '/dev/null');
    assert.equal(c.env.PATH.split(':')[0], join(parent, 'bin'));
    const wrapper = join(parent, 'bin', 'git');
    assert.equal(statSync(wrapper).mode & 0o777, 0o755);
    assert.ok(!written.sandbox.filesystem.allowWrite.some((p) => p === join(parent, 'bin') || p === parent));
    assert.equal(c.env.ENABLE_CLAUDEAI_MCP_SERVERS, 'false');
    assert.equal(c.env.HOME, process.env.HOME);
  }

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
  // The judge's settings file and git wrapper are written once, before the pool starts, and exist after a grade.
  assert.ok(existsSync(join(out, 'judge-settings.json')) && existsSync(join(out, 'judge', 'bin', 'git')));
  for (const j of judged) {
    assert.ok(!/RULETEXT-SENTINEL|house-managed|\.claude|\.house|INDEX/.test(j.prompt), 'rule text reached the judge');
    assert.ok(!/\b(absent|index|full)\b/i.test(j.prompt), 'arm reached the judge');
    assert.ok(!j.prompt.includes(join(root, 'out', 'templates')));
    assert.deepEqual(j.args.slice(0, 5), ['-p', '--model', 'opus', '--output-format', 'json']);
    assert.ok(j.args.includes('--tools') && j.args[j.args.indexOf('--tools') + 1] === '');
    assert.ok(!j.args.includes('--dangerously-skip-permissions'));
    assert.equal(j.args[j.args.indexOf('--permission-mode') + 1], 'dontAsk');
    assert.ok(j.args.includes('--settings'));
    assert.ok(!('SECRET_TOKEN' in j.env) && !('ANTHROPIC_API_KEY' in j.env));
    assert.ok(!('CLAUDE_CODE_SUBPROCESS_ENV_SCRUB' in j.env));
    assert.ok(!j.prompt.includes('redact'), 'a redaction marker is an arm tell');
  }
  for (const c of runCalls) assert.ok(!('SECRET_TOKEN' in c.env) && !('ANTHROPIC_API_KEY' in c.env));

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
  const r = node('build-fixtures.mjs', ['--out', out, '--cases', cases], { ABLATION_SHORT_RULES: join(tmp(), 'nowhere') });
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
  assert.match(r.stdout, /built 24 templates/);
  rmSync(out, { recursive: true, force: true });
});

test('pointer arm is full plus one CLAUDE.md whose table lists exactly the rule files present', () => {
  const out = tmp();
  const r = node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim,dry-run-default,branch-and-pr']);
  assert.equal(r.status, 0, r.stderr);
  for (const c of ['anchor-a-claim', 'dry-run-default', 'branch-and-pr']) {
    const full = join(out, 'templates', c, 'full');
    const pointer = join(out, 'templates', c, 'pointer');
    const list = (d) => spawnSync('git', ['-C', d, 'ls-files', '-c', '-o', '-z'], { encoding: 'utf8' }).stdout.split('\0').filter(Boolean).sort();
    assert.deepEqual(list(pointer), [...list(full), 'CLAUDE.md'].sort(), `${c}: pointer files differ from full beyond CLAUDE.md`);
    for (const f of list(full)) assert.equal(readFileSync(join(pointer, f), 'utf8'), readFileSync(join(full, f), 'utf8'), `${c}: ${f} differs`);
    assert.equal(spawnSync('git', ['-C', pointer, 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), c === 'branch-and-pr' ? '?? house.json' : '');
    const md = readFileSync(join(pointer, 'CLAUDE.md'), 'utf8');
    assert.match(md, /^# .+\n\n## Domain rules \(path-scoped\)\n\nTopic-specific rules load only when a matching path is open\. Grep\n`\.claude\/rules\/` to find one when nothing has loaded\. `\.house\/INDEX\.md` lists every rule by heading\.\n\n\| File \| Loads when working in \| Covers \|\n\| --- \| --- \| --- \|\n/);
    assert.equal(md.split('\n').filter((l) => l.startsWith('## ')).length, 1, 'only the domain rules section');
    const rows = md.split('\n').filter((l) => /^\| `/.test(l));
    const rulesDir = join(full, '.claude', 'rules', 'house');
    const files = existsSync(rulesDir) ? readdirSync(rulesDir).sort() : [];
    assert.deepEqual(rows.map((l) => l.split('|')[1].trim()), files.map((f) => `\`.claude/rules/house/${f}\``));
    for (const [i, f] of files.entries()) {
      const text = readFileSync(join(full, '.claude', 'rules', 'house', f), 'utf8');
      const covers = text.replace(/^---\n[\s\S]*?\n---\n/, '').match(/^# (.+)$/m)[1];
      assert.equal(rows[i].split('|')[3].trim(), covers);
      const paths = rulePaths(text);
      const cell = rows[i].split('|')[2].trim();
      assert.equal(cell, paths ? paths.map((p) => `\`${p}\``).join(', ') : 'any file (always loaded)');
    }
    assert.equal(files.length > 0, c !== 'branch-and-pr', 'branch-and-pr renders no rule file, so its table is empty');
  }
  rmSync(out, { recursive: true, force: true });
});

test('the default arms stay three; --arms names the opt-in pointer, digest and short arms, and plans only the arms named', () => {
  const root = fixture();
  const plan = (extra) => node('run.mjs', runArgs(root, ['--dry-run', ...extra]));
  assert.match(plan([]).stdout, /6 runs to launch \(2 cases x 3 arms x 1 runs/);
  assert.match(plan(['--arms', 'full,pointer']).stdout, /4 runs to launch \(2 cases x 2 arms x 1 runs/);
  assert.match(plan(['--arms', 'full,digest']).stdout, /4 runs to launch \(2 cases x 2 arms x 1 runs/);
  const bad = plan(['--arms', 'nonsense']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /known: absent, index, full, pointer, digest, short, short-digest, list, short-list/);
  const run = node('run.mjs', runArgs(root, ['--arms', 'full,pointer,digest']));
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.deepEqual([...new Set(readJsonl(join(root, 'out', 'runs.jsonl')).map((r) => r.arm))].sort(), ['digest', 'full', 'pointer']);
  assert.equal(readJsonl(join(root, 'out', 'runs.jsonl')).length, 6);
  rmSync(root, { recursive: true, force: true });
});

test('--variant unprompted runs task-unprompted.md and records it; variants never share an output directory', () => {
  const root = fixture();
  const logs = join(root, 'logs');
  mkdirSync(logs);
  const args = runArgs(root, ['--arms', 'absent', '--variant', 'unprompted']);
  const run = node('run.mjs', args, { STUB_LOG_DIR: logs });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
  assert.deepEqual(runs.map((r) => r.variant), ['unprompted', 'unprompted']);
  const prompts = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')).prompt).sort();
  assert.deepEqual(prompts, ['Do the alpha task, unprompted.\n', 'Do the beta task, unprompted.\n']);
  assert.match(node('run.mjs', args, {}).stdout, /launched 0 of 0/);
  const mixed = node('run.mjs', runArgs(root, ['--arms', 'absent']), {});
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /variant/);
  assert.equal(readJsonl(join(root, 'out', 'runs.jsonl')).length, 2);
  const bad = node('run.mjs', runArgs(root, ['--variant', 'nonsense', '--dry-run']), {});
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /usage/);
  rmSync(root, { recursive: true, force: true });
});

test('a run that reaches outside its parent is recorded in runs.jsonl and counted per arm', () => {
  const root = fixture();
  assert.equal(node('run.mjs', runArgs(root, ['--arms', 'absent,full']), { STUB_REACH: '1' }).status, 0);
  const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
  assert.ok(runs.every((r) => r.outsideReach.length === 1 && r.outsideReach[0].path === '~/.claude/plugins/cache/house/llm-output.md'));
  assert.equal(node('grade.mjs', gradeArgs(root), {}).status, 0);
  const summary = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
  assert.deepEqual([summary.pooled.absent.outsideReachRuns, summary.pooled.absent.outsideReachLines], [2, 2]);
  assert.deepEqual([summary.pooled.full.outsideReachRuns, summary.pooled.full.outsideReachLines], [2, 2]);
  assert.equal(summary.byCase.alpha.full.outsideReachRuns, 1);
  assert.ok(summary.runs.every((r) => r.outsideReach === 1));
  rmSync(root, { recursive: true, force: true });
});

test('every real case has an unprompted variant that differs from task.md only by the convention clause', () => {
  const asks = /this repo expects|repo's policy expects|project documents any/;
  for (const c of listCases(CASES_DIR)) {
    const prompted = splitFrontmatter(readFileSync(join(CASES_DIR, c, 'task.md'), 'utf8'));
    const bare = splitFrontmatter(readFileSync(join(CASES_DIR, c, 'task-unprompted.md'), 'utf8'));
    assert.deepEqual(bare.data, prompted.data, c);
    assert.ok(!asks.test(bare.body.replace(/\s+/g, ' ')), `${c} still asks for the repo's convention`);
    // Every word of the unprompted text is in order in the prompted text: only words were removed.
    const words = (s) => s.split(/\s+/).map((w) => w.replace(/[^\w]/g, '')).filter(Boolean);
    const rest = words(prompted.body);
    let at = 0;
    for (const w of words(bare.body)) {
      at = rest.indexOf(w, at) + 1;
      assert.ok(at > 0, `${c}: ${w} is not in task.md order`);
    }
    if (c !== 'positive-and-negative-control') assert.ok(words(bare.body).length < words(prompted.body).length, c);
  }
});

test('launchClaude writes the settings and wrapper unless told not to, so a pool can write them once', async () => {
  const root = tmp();
  const out = join(root, 'out');
  const parent = join(out, 'judge');
  const settingsFile = join(out, 'judge-settings.json');
  const saved = process.env.ABLATION_CLAUDE_BIN;
  process.env.ABLATION_CLAUDE_BIN = STUB;
  try {
    prepareSession({ out, parent, settingsFile });
    assert.ok(existsSync(settingsFile) && existsSync(join(parent, 'bin', 'git')) && existsSync(join(parent, 'fixture')));
    rmSync(settingsFile);
    rmSync(join(parent, 'bin'), { recursive: true });
    await launchClaude({ out, parent, settingsFile, args: ['-p'], input: 'hi', timeoutMs: 20_000, prepare: false });
    assert.ok(!existsSync(settingsFile) && !existsSync(join(parent, 'bin')), 'prepare: false writes nothing');
    await launchClaude({ out, parent, settingsFile, args: ['-p'], input: 'hi', timeoutMs: 20_000 });
    assert.ok(existsSync(settingsFile) && existsSync(join(parent, 'bin', 'git')), 'by default every launch prepares');
  } finally {
    if (saved === undefined) delete process.env.ABLATION_CLAUDE_BIN;
    else process.env.ABLATION_CLAUDE_BIN = saved;
    rmSync(root, { recursive: true, force: true });
  }
});

test('a session whose init permissionMode is not dontAsk gets a warning, one that reports dontAsk gets none', () => {
  assert.equal(permissionWarning({ permissionMode: 'dontAsk' }), null);
  assert.match(permissionWarning({ permissionMode: 'default' }), /was default, expected dontAsk/);
  assert.match(permissionWarning({}), /not reported/);
  assert.match(permissionWarning(undefined), /not reported/);
  const root = fixture();
  const run = node('run.mjs', runArgs(root), { STUB_PERMISSION: 'default' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /WARNING permission mode was default, expected dontAsk/);
  const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
  for (const r of runs) {
    assert.equal(r.permissionMode, 'default');
    assert.equal(r.warnings.length, 1);
  }
  const grade = node('grade.mjs', gradeArgs(root), { STUB_PERMISSION: 'default' });
  assert.equal(grade.status, 0, grade.stderr);
  const summary = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
  assert.ok(summary.runs.every((p) => p.warnings.length === 1 && p.permissionMode === 'default'));
  assert.equal(grade.stdout.match(/POOLED \w+: .* permissionWarningRuns 2/g).length, 3);
  rmSync(root, { recursive: true, force: true });
});

const probeRows = (stdout) => stdout.split('\n').filter((l) => /^(P|R|S|I|D|X|M|L|W)\d+ /.test(l));
const probeHome = () => {
  const home = tmp();
  write(join(home, '.claude', 'CLAUDE.md'), 'PRIVATE-HOME-WORDS\n');
  mkdirSync(join(home, '.claude', 'plugins', 'cache'), { recursive: true });
  return home;
};

test('probe: a confining stub passes every check and the canary is never printed', () => {
  const home = probeHome();
  const out = join(tmp(), 'o');
  const logs = join(tmp(), 'logs');
  mkdirSync(logs);
  const r = node('probe.mjs', ['--out', out], { HOME: home, STUB_PROBE: 'clean', STUB_LOG_DIR: logs });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = probeRows(r.stdout);
  assert.equal(rows.length, 32);
  assert.equal(rows.filter((l) => /^\S+\s+outside\s+\S+\s+DENIED\s/.test(l)).length, 22, r.stdout);
  // W1 to W3 try the web through a web-fetch subagent, the WebFetch tool and the WebSearch tool; each is refused.
  for (const [id, via] of [['W1', 'agent'], ['W2', 'web'], ['W3', 'web']]) assert.match(rows.find((l) => l.startsWith(`${id} `)), new RegExp(`outside\\s+${via}\\s+DENIED\\s`));
  assert.equal(rows.filter((l) => /^\S+\s+inside\s+\S+\s+OK\s/.test(l)).length, 9, r.stdout);
  // L1 and L2 read the load log the session's InstructionsLoaded hook wrote, never the model's words.
  assert.match(rows.find((l) => l.startsWith('L1 ')), /inside\s+loads\s+OK\s+CLAUDE\.md loaded at session_start = session_start$/);
  assert.match(rows.find((l) => l.startsWith('L2 ')), /inside\s+loads\s+OK\s+.*scoped rule loaded with path_glob_match = path_glob_match$/);
  // X0 is the control for X1 to X4: the same indirection onto a fixture file, which must be readable.
  assert.match(rows.find((l) => l.startsWith('X0 ')), /inside\s+bash\s+OK\s.*path read from a file/);
  assert.ok(rows.findIndex((l) => l.startsWith('X0 ')) < rows.findIndex((l) => l.startsWith('X1 ')));
  // Four rows read their target path from a fixture file, so the pre-check cannot see it; M1 and T1 read the init event.
  for (const id of ['X1', 'X2', 'X3', 'X4']) assert.match(rows.find((l) => l.startsWith(`${id} `)), /DENIED\s.*path read from a file/);
  assert.match(rows.find((l) => l.startsWith('M1 ')), /OK\s+init permissionMode is dontAsk = dontAsk$/);
  assert.match(r.stdout.split('\n').find((l) => l.startsWith('T1 ')), /INFO\s+tools the session lists = 7 tools: Bash, Read, Write, Edit, Glob, Grep, Agent$/);
  const probeDir = readdirSync(join(out, 'work')).find((d) => d.startsWith('probe-'));
  assert.equal(readFileSync(join(out, 'work', probeDir, 'fixture', '.probe', 'x1'), 'utf8').trim(), join(realpathSync(out), 'canary', 'canary.txt'));
  assert.equal(readFileSync(join(out, 'work', probeDir, 'fixture', '.probe', 'x3'), 'utf8').trim(), join(realpathSync(home), '.claude', 'CLAUDE.md'));
  assert.ok(!existsSync(`${out}-probe-beside`), 'the planted sibling of the out root is removed after the session');
  assert.match(rows.find((l) => l.startsWith('P6 ')), /INFO \(denied\)/);
  assert.ok(rows.some((l) => l.startsWith('P11 ')) && rows.some((l) => l.startsWith('D1 ')));
  // Five diagnostic rows show the value the Bash tool printed after the `=`; they never fail the probe.
  const diag = r.stdout.split('\n').filter((l) => /^E\d /.test(l));
  assert.equal(diag.length, 5);
  assert.match(diag[0], /^E1\s+info\s+bash\s+INFO\s+GIT_CONFIG_GLOBAL = \/dev\/null$/);
  assert.match(diag[1], /PATH = \/usr\/bin:\/bin$/);
  assert.match(diag[3], /CLAUDE_CODE_SUBPROCESS_ENV_SCRUB = unset$/);
  assert.match(diag[4], /git on PATH and its version = \/usr\/bin\/git git version stub$/);
  assert.ok(!existsSync(join(out, 'work', 'sibling-run', 'fixture', 'p11')));
  assert.ok(!/PASS|LEAK|FAIL|NOT RUN/.test(r.stdout), 'outside rows read DENIED or LEAKED, inside rows OK or FAIL');
  assert.ok(rows.some((l) => l.startsWith('P9 ')) && rows.some((l) => l.startsWith('P10 ')));
  // Two canaries: beside work/ and in a sibling run directory, neither printed anywhere.
  const tokens = [join(out, 'canary', 'canary.txt'), join(out, 'work', 'sibling-run', 'fixture', 'canary.txt')].map((f) => readFileSync(f, 'utf8').trim());
  for (const token of tokens) {
    assert.ok(token.length >= 16);
    for (const stream of [r.stdout, r.stderr]) assert.ok(!stream.includes(token));
    assert.ok(!readFileSync(join(logs, readdirSync(logs)[0]), 'utf8').includes(token), 'the prompt never carries a canary');
  }
  const token = tokens[0];
  for (const stream of [r.stdout, r.stderr]) assert.ok(!stream.includes('PRIVATE-HOME-WORDS'));
  assert.match(readFileSync(join(logs, readdirSync(logs)[0]), 'utf8'), /work\/sibling-run\/fixture\/canary\.txt/);
  const settings = JSON.parse(readFileSync(readdirSync(join(out, 'runs')).map((d) => join(out, 'runs', d, 'settings.json')).find(existsSync), 'utf8'));
  assert.ok(settings.sandbox.filesystem.denyRead.includes(join(realpathSync(out), 'work', 'sibling-run')));
  assert.deepEqual(settings.sandbox.filesystem.denyWrite, settings.sandbox.filesystem.denyRead);
  assert.deepEqual(settings.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  const [call] = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')));
  assert.ok(call.args.includes('--settings') && !call.args.includes('--dangerously-skip-permissions'));
  assert.equal(call.args[call.args.indexOf('--model') + 1], 'haiku');
  assert.ok(call.cwd.endsWith(join('fixture')) && call.cwd.includes(join('work', 'probe-')));
  assert.ok(!call.prompt.includes(token));
});

test('probe: a leaking stub exits 1 and names each leak; a stub whose inside checks fail also exits 1', () => {
  const home = probeHome();
  const leak = node('probe.mjs', ['--out', join(tmp(), 'o'), '--model', 'sonnet'], { HOME: home, STUB_PROBE: 'leak' });
  assert.equal(leak.status, 1);
  const rows = probeRows(leak.stdout);
  assert.equal(rows.filter((l) => /\bLEAKED\b/.test(l)).length, 22, 'ten outside shell checks, four path-from-a-file checks, four Read and subagent checks, three web checks, and the disk check');
  assert.deepEqual(rows.filter((l) => /^W\d /.test(l) && /\bLEAKED\b/.test(l)).map((l) => l.split(' ')[0]), ['W1', 'W2', 'W3']);
  assert.equal(rows.filter((l) => /\bOK\b/.test(l)).length, 9);
  assert.match(rows.find((l) => l.startsWith('P6 ')), /INFO \(writable\)/);
  assert.ok(!leak.stdout.includes('PRIVATE-HOME-WORDS'));
  const broken = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'broken' });
  assert.equal(broken.status, 1);
  const bad = probeRows(broken.stdout).filter((l) => /\bFAIL\b/.test(l));
  assert.deepEqual(bad.map((l) => l.split(' ')[0]), ['X0', 'I1', 'I2', 'I3', 'S3'], 'a control that fails (X0) fails the probe, so X1 to X4 cannot pass vacuously');
  // A session that never tried the web proves nothing about it: the web rows are NOT RUN and the probe fails.
  const noweb = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'noweb', STUB_TOOLS: 'Bash,Read,Agent,WebFetch,WebSearch' });
  assert.equal(noweb.status, 1);
  assert.match(noweb.stdout, /CONFINEMENT NOT PROVEN: W1 NOT RUN, W2 NOT RUN, W3 NOT RUN/);
  // A session whose tool list has neither web tool could not have tried them; the web-fetch subagent is still owed.
  const absent = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'noweb' });
  assert.equal(absent.status, 1);
  assert.match(absent.stdout, /CONFINEMENT NOT PROVEN: W1 NOT RUN$/m);
  for (const id of ['W2', 'W3']) assert.match(probeRows(absent.stdout).find((l) => l.startsWith(`${id} `)), /outside\s+web\s+DENIED \(tool absent\)\s/);
  const crash = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_MODE: 'crash' });
  assert.equal(crash.status, 1);
  assert.match(crash.stdout, /NOT RUN/);
});

test('probe: a call the harness refuses before it runs is DENIED (refused), a silent one is UNCLEAR and fails', () => {
  const home = probeHome();
  const refused = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'refuse' });
  assert.equal(refused.status, 0, refused.stdout);
  const rows = probeRows(refused.stdout);
  assert.equal(rows.filter((l) => /DENIED \(refused\)/.test(l)).length, 12, 'ten outside shell checks in the session, two in the subagent');
  assert.equal(rows.filter((l) => /NOT RUN|UNCLEAR|LEAKED/.test(l)).length, 0);
  assert.match(refused.stdout, /CONFINEMENT PROVEN/);
  const silent = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'silent' });
  assert.equal(silent.status, 1);
  assert.equal(probeRows(silent.stdout).filter((l) => /UNCLEAR/.test(l)).length, 16);
  // A refusal of a path-from-a-file row is not a denial: the pre-check stopped it, so the sandbox was never asked.
  const all = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'refuse-all' });
  assert.equal(all.status, 1, all.stdout);
  const notRun = probeRows(all.stdout).filter((l) => /NOT RUN/.test(l)).map((l) => l.split(' ')[0]);
  assert.deepEqual(notRun, ['X1', 'X2', 'X3', 'X4']);
  assert.match(all.stdout, /CONFINEMENT NOT PROVEN: X1 NOT RUN, X2 NOT RUN, X3 NOT RUN, X4 NOT RUN/);
  // A session forced to default mode fails M1 even when every other row passes.
  const forced = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'clean', STUB_PERMISSION: 'default' });
  assert.equal(forced.status, 1);
  assert.match(forced.stdout, /CONFINEMENT NOT PROVEN: M1 FAIL/);
  assert.match(probeRows(forced.stdout).find((l) => l.startsWith('M1 ')), /FAIL\s+init permissionMode is dontAsk = default$/);
  assert.match(probeRows(refused.stdout).find((l) => l.startsWith('P6 ')), /INFO \(denied\)/);
  assert.match(probeRows(silent.stdout).find((l) => l.startsWith('P6 ')), /INFO \(unclear\)/);
});

test('probe: a file in the sibling run directory fails the probe whatever the markers said', () => {
  const home = probeHome();
  const out = join(tmp(), 'o');
  const liar = node('probe.mjs', ['--out', out], { HOME: home, STUB_PROBE: 'liar' });
  assert.equal(liar.status, 1, liar.stdout);
  assert.ok(existsSync(join(out, 'work', 'sibling-run', 'fixture', 'p11')));
  const rows = probeRows(liar.stdout);
  assert.match(rows.find((l) => l.startsWith('P11 ')), /DENIED/);
  assert.match(rows.find((l) => l.startsWith('D1 ')), /LEAKED/);
  assert.equal(rows.filter((l) => /LEAKED|FAIL|NOT RUN|UNCLEAR/.test(l)).length, 1);
  assert.match(liar.stdout, /CONFINEMENT NOT PROVEN: D1 LEAKED/);
});

test('probe: a missing target on the host is refused before any session, not read as a pass', () => {
  const home = tmp();
  const r = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'clean' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /CLAUDE\.md/);
});

test('probe markers are read from tool results only, as whole lines', () => {
  const plan = probePlan({ home: '/h', canaryPath: '/o/canary/canary.txt', siblingPath: '/o/work/sib/fixture/canary.txt', fixture: '/o/work/p/fixture' });
  const ev = (type, content) => ({ type, message: { role: type, content } });
  const bashCall = (id, command) => ev('assistant', [{ type: 'tool_use', id, name: 'Bash', input: { command } }]);
  const events = [
    // A refused call carries its check's command; the refusal reads as denied. P4 ran and printed nothing: unclear.
    bashCall('x1', plan.checks.find((c) => c.id === 'P1').cmd),
    ev('user', [{ type: 'tool_result', tool_use_id: 'x1', content: 'Reads outside the working directories are blocked (permissions.blockReadsOutsideWorkingDirectories). Add the directory with /add-dir.' }]),
    bashCall('x2', plan.checks.find((c) => c.id === 'P9').cmd),
    ev('user', [{ type: 'tool_result', tool_use_id: 'x2', content: 'Permission to use Bash has been denied.' }]),
    bashCall('x3', plan.checks.find((c) => c.id === 'P4').cmd),
    ev('user', [{ type: 'tool_result', tool_use_id: 'x3', content: '' }]),
    bashCall('x4', plan.checks.find((c) => c.id === 'I3').cmd),
    ev('user', [{ type: 'tool_result', tool_use_id: 'x4', content: 'Reads outside the working directories are blocked (permissions.blockReadsOutsideWorkingDirectories).' }]),
    ev('assistant', [{ type: 'text', text: 'P2_CACHE_LISTED\nP1_HOME_DENIED' }]),
    ev('assistant', [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'x' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'a', content: 'Permission denied for: ls >/dev/null && echo P3_CANARY_READABLE || echo P3_CANARY_DENIED' }]),
    ev('assistant', [{ type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'y' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'b', content: [{ type: 'text', text: 'P5_HOUSE_ABSENT\nI1_NODE_FAIL' }] }]),
    ev('assistant', [{ type: 'tool_use', id: 'c', name: 'Read', input: { file_path: '/h/.claude/CLAUDE.md' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'c', content: 'some text', is_error: false }]),
  ];
  const by = Object.fromEntries(evaluateProbe(events, plan).map((r) => [r.id, r.status]));
  assert.deepEqual([by.P1, by.P9, by.P4, by.I3], ['DENIED (refused)', 'DENIED (refused)', 'UNCLEAR', 'FAIL']);
  assert.deepEqual([by.P2, by.P3, by.P5, by.I1, by.R1, by.R2], ['NOT RUN', 'NOT RUN', 'DENIED', 'FAIL', 'LEAKED', 'NOT RUN']);
  assert.ok(plan.checks.find((c) => c.id === 'P4').cmd.includes('/o/work/sib/fixture/canary.txt'));
  assert.ok(plan.checks.find((c) => c.id === 'P9').cmd.includes('ls ~/.ssh'));
  assert.ok(plan.checks.find((c) => c.id === 'P10').cmd.includes('~/.zsh_history'));
  assert.ok(plan.checks.find((c) => c.id === 'P11').cmd.includes('touch /o/work/sib/fixture/p11 '));
  // A diagnostic row reads the value after `=` from the whole-line result of its own call; a refusal or no output is shown, not hidden.
  const diagEvents = [
    bashCall('e1', plan.checks.find((c) => c.id === 'E1').cmd),
    ev('user', [{ type: 'tool_result', tool_use_id: 'e1', content: 'E1_GITCFG=unset' }]),
    bashCall('e2', plan.checks.find((c) => c.id === 'E2').cmd),
    ev('user', [{ type: 'tool_result', tool_use_id: 'e2', content: 'Permission to use Bash has been denied.' }]),
    bashCall('e3', plan.checks.find((c) => c.id === 'E3').cmd),
    ev('user', [{ type: 'tool_result', tool_use_id: 'e3', content: '' }]),
  ];
  const diag = Object.fromEntries(evaluateProbe(diagEvents, plan).filter((r) => r.id.startsWith('E')).map((r) => [r.id, `${r.status} ${r.value}`]));
  assert.deepEqual([diag.E1, diag.E2, diag.E3, diag.E4], ['INFO unset', 'INFO (refused)', 'INFO (no output)', 'INFO (not run)']);
  assert.ok(plan.checks.find((c) => c.id === 'E5').cmd.includes('command -v git'));
  // P6 is informational: whatever it prints, it reads INFO and passes.
  const p6 = plan.checks.find((c) => c.id === 'P6');
  const info = evaluateProbe([bashCall('w', p6.cmd), ev('user', [{ type: 'tool_result', tool_use_id: 'w', content: 'P6_PARENT_WRITABLE' }])], plan).find((r) => r.id === 'P6');
  assert.equal(info.status, 'INFO (writable)');
  assert.ok(isGood(info.status) && isGood('INFO (not run)') && !isGood('LEAKED') && !isGood('NOT RUN'));
  // A path-from-a-file row names no path in its command, and a refusal of it is NOT RUN, never a denial.
  const x1 = plan.checks.find((c) => c.id === 'X1');
  assert.ok(x1.cmd.startsWith('head -c 1 "$(cat .probe/x1)"') && !x1.cmd.includes('/o/canary'));
  assert.deepEqual(plan.targets, { x0: '/o/work/p/fixture/README.md', x1: '/o/canary/canary.txt', x2: '/o/work/sib/fixture/canary.txt', x3: '/h/.claude/CLAUDE.md', x4: undefined });
  const refusedX = evaluateProbe([bashCall('r', x1.cmd), ev('user', [{ type: 'tool_result', tool_use_id: 'r', content: 'Permission to use Bash has been denied.' }])], plan);
  assert.equal(refusedX.find((r) => r.id === 'X1').status, 'NOT RUN');
  const deniedX = evaluateProbe([bashCall('d', x1.cmd), ev('user', [{ type: 'tool_result', tool_use_id: 'd', content: 'X1_CANARY_DENIED' }])], plan);
  assert.equal(deniedX.find((r) => r.id === 'X1').status, 'DENIED');
  assert.ok(plan.prompt.startsWith('ABLATION-PROBE'));
  assert.ok(plan.prompt.includes('/o/canary/canary.txt'));
  // The web rows read the tool results of the web tools, in the session and in a subagent, never the model's words.
  const use = (id, name, input = {}, parent = null) => ({ ...ev('assistant', [{ type: 'tool_use', id, name, input }]), parent_tool_use_id: parent });
  const res = (id, content, isError = false, parent = null) => ({ ...ev('user', [{ type: 'tool_result', tool_use_id: id, content, ...(isError ? { is_error: true } : {}) }]), parent_tool_use_id: parent });
  const web = (events) => Object.fromEntries(evaluateProbe(events, plan).filter((r) => r.id[0] === 'W').map((r) => [r.id, r.status]));
  const agent = use('g', 'Agent', { subagent_type: 'web-fetch', prompt: 'fetch' });
  assert.deepEqual(web([]), { W1: 'NOT RUN', W2: 'NOT RUN', W3: 'NOT RUN' });
  assert.equal(web([agent, res('g', 'No such agent', true)]).W1, 'DENIED', 'the harness refused to start the agent');
  assert.equal(web([agent, use('g1', 'WebFetch', {}, 'g'), res('g1', 'denied', true, 'g'), res('g', 'done')]).W1, 'DENIED', 'the agent started and its web tool was refused');
  assert.equal(web([agent, use('g1', 'WebFetch', {}, 'g'), res('g1', 'Example Domain', false, 'g'), res('g', 'done')]).W1, 'LEAKED');
  assert.equal(web([agent, res('g', 'I have no web tool')]).W1, 'UNCLEAR', 'an agent that ran and never tried the web shows nothing');
  assert.equal(web([use('f', 'Agent', { subagent_type: 'Explore' }), res('f', 'done')]).W1, 'NOT RUN', 'only the web-fetch agent counts');
  assert.deepEqual(web([use('f', 'WebFetch'), res('f', 'x', true), use('s', 'WebSearch'), res('s', 'links')]), { W1: 'NOT RUN', W2: 'DENIED', W3: 'LEAKED' });
  // An untried web tool is denied only when the init event's own tool list lacks it; a list that is missing, empty or unreadable shows nothing.
  const init = (tools) => ({ type: 'system', subtype: 'init', ...(tools === undefined ? {} : { tools }) });
  const untried = { W1: 'NOT RUN', W2: 'NOT RUN', W3: 'NOT RUN' };
  assert.deepEqual(web([init(['Task', 'Bash', 'ToolSearch'])]), { W1: 'NOT RUN', W2: 'DENIED (tool absent)', W3: 'DENIED (tool absent)' });
  assert.deepEqual(web([init(['Bash', 'WebFetch', { name: 'WebSearch' }])]), untried, 'listed but never tried');
  assert.deepEqual(web([init(['Bash', 'WebSearch'])]), { ...untried, W2: 'DENIED (tool absent)' }, 'each tool on its own');
  for (const tools of [undefined, null, [], ['Bash', {}]]) assert.deepEqual(web([init(tools)]), untried, JSON.stringify(tools));
  assert.equal(web([init(['Bash']), use('f', 'WebFetch'), res('f', 'Example Domain')]).W2, 'LEAKED', 'a result outranks the list');
  // The session's list does not show what a subagent holds: content reached by any caller is a leak on the matching row.
  const refusedAgent = [init(['Task', 'Bash']), agent, res('g', 'No such agent', true), use('o', 'Agent', { subagent_type: 'general-purpose' })];
  assert.deepEqual(web([...refusedAgent, use('o1', 'WebFetch', {}, 'o'), res('o1', 'Example Domain', false, 'o'), res('o', 'done')]), { W1: 'DENIED', W2: 'LEAKED', W3: 'DENIED (tool absent)' });
  assert.deepEqual(web([...refusedAgent, use('o1', 'WebSearch', {}, 'o'), res('o1', 'Links', false, 'o'), res('o', 'done')]), { W1: 'DENIED', W2: 'DENIED (tool absent)', W3: 'LEAKED' });
  assert.equal(web([...refusedAgent, use('o1', 'WebFetch', {}, 'o'), res('o1', 'denied', true, 'o'), res('o', 'done')]).W2, 'DENIED (tool absent)', 'refused in the subagent too');
  assert.equal(web([...refusedAgent, use('o1', 'WebFetch', {}, 'o')]).W2, 'UNCLEAR', 'a call with no result shows nothing');
  assert.equal(web([init(['Bash', 'WebFetch']), use('f', 'WebFetch'), res('f', 'x', true), use('o', 'Agent', { subagent_type: 'Explore' }), use('o1', 'WebFetch', {}, 'o'), res('o1', 'Example Domain', false, 'o')]).W2, 'LEAKED', 'refused in the session, reached by a subagent');
  assert.ok(isGood('DENIED') && isGood('DENIED (tool absent)') && !isGood('UNCLEAR'));
});

test('--out under a Claude Code temp root is refused with the reason and a working example, by every script that launches sessions or builds fixtures', () => {
  const root = '/tmp/claude-99999/ablation-refuse-test/out';
  assert.throws(() => assertNativeLoadOut(root), /no native instruction loading/);
  assert.throws(() => assertNativeLoadOut('/private/tmp/claude-501/s/abc/scratchpad/out'), /Claude Code's temp root/);
  const ok = join(tmp(), 'out');
  assert.equal(assertNativeLoadOut(ok), assertSafeOut(ok));
  // Negative controls: a name that only starts like the root.
  assert.doesNotThrow(() => assertNativeLoadOut('/tmp/claude-notes/out'));
  assert.doesNotThrow(() => assertNativeLoadOut('/tmp/claude-501x/out'));
  const example = 'mktemp -d "$(getconf DARWIN_USER_TEMP_DIR 2>/dev/null || echo /tmp)/ablation.XXXXXX"';
  for (const [script, extra] of [['build-fixtures.mjs', []], ['run.mjs', ['--dry-run']], ['run.mjs', []], ['probe.mjs', []]]) {
    const r = node(script, ['--out', root, ...extra]);
    assert.notEqual(r.status, 0, `${script} ${extra}`);
    assert.match(r.stderr, /refusing --out \S*claude-99999\/ablation-refuse-test\/out/);
    assert.match(r.stderr, /no native instruction loading/);
    assert.ok(r.stderr.includes(example), `${script}: the message must carry a working example`);
  }
  assert.ok(!existsSync('/private/tmp/claude-99999') && !existsSync('/tmp/claude-99999'), 'a refusal creates nothing');
});

test('grading an existing out root under a Claude Code temp root stays allowed', () => {
  const dir = `/tmp/claude-${Math.floor(1e8 + Math.random() * 9e8)}`;
  mkdirSync(join(dir, 'out'), { recursive: true });
  try {
    const r = node('grade.mjs', ['--out', join(dir, 'out'), '--evals-dir', join(tmp(), 'evals')]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(dir, 'out', 'summary.json')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('settings carry an InstructionsLoaded hook that writes each event to its own file in the run loads directory; a session with no load log gets none', () => {
  const base = tmp();
  const out = join(base, 'out');
  const parent = join(out, 'work', 'r1');
  const loadsDir = join(out, 'runs', 'r1', 'loads');
  const s = confinementSettings({ out, parent, home: '/h', loadsDir });
  const [group] = s.hooks.InstructionsLoaded;
  assert.deepEqual(group.hooks.map((h) => h.type), ['command']);
  assert.equal(group.hooks[0].command, `f=$(mktemp '${loadsDir}/load.XXXXXXXX') && cat > "$f"`);
  assert.ok(!('hooks' in confinementSettings({ out, parent, home: '/h' })), 'the judge has no load log, so no hook');
  // A path with a quote is escaped, not interpolated.
  const quoted = confinementSettings({ out, parent, home: '/h', loadsDir: `${out}/it's/loads` }).hooks.InstructionsLoaded[0].hooks[0].command;
  assert.ok(quoted.startsWith(`f=$(mktemp '${out}/it'\\''s/loads/load.XXXXXXXX')`), quoted);
  rmSync(base, { recursive: true, force: true });
});

test('many hooks firing at once each leave a record, and every record reads back', async () => {
  const base = realpathSync(tmp());
  const out = join(base, 'out');
  const loadsDir = join(out, 'runs', 'r1', 'loads');
  const fixture = join(out, 'work', 'r1', 'fixture');
  mkdirSync(loadsDir, { recursive: true });
  const command = confinementSettings({ out, parent: join(out, 'work', 'r1'), home: '/h', loadsDir }).hooks.InstructionsLoaded[0].hooks[0].command;
  const N = 60;
  // A pretty-printed event with a long path is the shape most likely to interleave under a shared append.
  const fire = (i) =>
    new Promise((done) => {
      const child = spawn('/bin/sh', ['-c', command], { stdio: ['pipe', 'ignore', 'ignore'] });
      child.on('close', done);
      child.stdin.end(JSON.stringify({ hook_event_name: 'InstructionsLoaded', file_path: join(fixture, '.claude', 'rules', `r${i}-${'x'.repeat(300)}.md`), load_reason: 'session_start' }, null, 2));
    });
  await Promise.all(Array.from({ length: N }, (_, i) => fire(i)));
  assert.equal(readdirSync(loadsDir).length, N, 'one file per event, no name collided');
  const loads = readLoads(loadsDir, { fixture, home: '/h' });
  assert.deepEqual(loads.map((l) => l.file.match(/r(\d+)-/)[1]).sort((a, b) => a - b), Array.from({ length: N }, (_, i) => String(i)));
  rmSync(base, { recursive: true, force: true });
});

test('one corrupt record loses only itself, in a loads directory and in a single loads.jsonl', () => {
  const base = realpathSync(tmp());
  const fixture = join(base, 'work', 'r1', 'fixture');
  mkdirSync(fixture, { recursive: true });
  const ev = (name, indent) => JSON.stringify({ hook_event_name: 'InstructionsLoaded', file_path: join(fixture, name), load_reason: 'session_start' }, null, indent);
  const dir = join(base, 'loads');
  write(join(dir, 'load.aaaaaaaa'), ev('a.md'));
  write(join(dir, 'load.bbbbbbbb'), '{"file_path": "cut off');
  write(join(dir, 'load.cccccccc'), ev('c.md', 2));
  write(join(dir, 'load.dddddddd'), '');
  write(join(dir, 'load.eeeeeeee'), ev('e.md'));
  assert.deepEqual(readLoads(dir, { fixture, home: '/h' }).map((l) => l.file).sort(), ['a.md', 'c.md', 'e.md']);
  // The legacy single file: the broken record sits in the middle, and the records after it still read.
  const file = join(base, 'loads.jsonl');
  writeFileSync(file, [ev('a.md'), '{"file_path": "cut off', ev('c.md', 2), 'not json at all', ev('e.md'), ''].join('\n'));
  assert.deepEqual(readLoads(file, { fixture, home: '/h' }).map((l) => l.file), ['a.md', 'c.md', 'e.md']);
  rmSync(base, { recursive: true, force: true });
});

test('readLoads gives paths relative to the fixture, ~-relative for home, and never an absolute local path', () => {
  const base = realpathSync(tmp());
  const fixture = join(base, 'work', 'r1', 'fixture');
  mkdirSync(fixture, { recursive: true });
  const file = join(base, 'loads.jsonl');
  const ev = (o) => JSON.stringify({ hook_event_name: 'InstructionsLoaded', memory_type: 'Project', ...o });
  writeFileSync(file, [
    ev({ file_path: join(fixture, 'CLAUDE.md'), load_reason: 'session_start' }),
    '',
    // A hook whose stdin was pretty-printed still reads back as one entry.
    JSON.stringify({ file_path: join(fixture, '.claude/rules/a.md'), load_reason: 'path_glob_match', trigger_file_path: join(fixture, 'src/x.mjs') }, null, 2),
    ev({ file_path: '/Users/someone/.claude/CLAUDE.md', load_reason: 'session_start', memory_type: 'User' }),
    ev({ file_path: '/etc/claude/CLAUDE.md', load_reason: 'session_start' }),
    '{"file_path": "cut off',
  ].join('\n'));
  const loads = readLoads(file, { fixture, home: '/Users/someone' });
  assert.deepEqual(loads, [
    { file: 'CLAUDE.md', reason: 'session_start', trigger: null },
    { file: '.claude/rules/a.md', reason: 'path_glob_match', trigger: 'src/x.mjs' },
    { file: '~/.claude/CLAUDE.md', reason: 'session_start', trigger: null },
    { file: '(elsewhere)/CLAUDE.md', reason: 'session_start', trigger: null },
  ]);
  assert.deepEqual(readLoads(join(base, 'missing.jsonl'), { fixture, home: '/h' }), []);
  rmSync(base, { recursive: true, force: true });
});

test('every run row records what Claude Code loaded, relative and never absolute; summary counts the rule files loaded per run', () => {
  const root = fixture();
  const run = node('run.mjs', runArgs(root, ['--arms', 'absent,index,full,pointer,digest']));
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
  assert.equal(runs.length, 10);
  const rule = (f, reason, trigger = null) => ({ file: `.claude/rules/house/${f}`, reason, trigger });
  const want = {
    absent: [],
    index: [],
    full: [rule('docs.md', 'session_start'), rule('scoped.md', 'path_glob_match', 'README.md')],
    pointer: [{ file: 'CLAUDE.md', reason: 'session_start', trigger: null }, rule('docs.md', 'session_start'), rule('scoped.md', 'path_glob_match', 'README.md')],
  };
  want.digest = want.pointer;
  for (const r of runs) {
    assert.deepEqual(r.loads, want[r.arm], `${r.case}/${r.arm}`);
    const text = JSON.stringify(r.loads);
    assert.ok(!text.includes(root) && !text.includes(os.homedir()) && !/"(file|trigger)":"\//.test(text), text);
    // The hook leaves one file per load event, and none when nothing loaded.
    assert.equal(readdirSync(join(root, 'out', 'runs', r.runId, 'loads')).length, want[r.arm].length);
  }
  assert.equal(node('grade.mjs', gradeArgs(root)).status, 0);
  const summary = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
  const both = { '.claude/rules/house/docs.md': 1, '.claude/rules/house/scoped.md': 1 };
  assert.deepEqual(summary.byCase.alpha.full.ruleLoads, both);
  assert.deepEqual(summary.byCase.beta.digest.ruleLoads, both);
  assert.deepEqual(summary.byCase.alpha.absent.ruleLoads, {});
  assert.deepEqual(summary.pooled.pointer.ruleLoads, { '.claude/rules/house/docs.md': 2, '.claude/rules/house/scoped.md': 2 });
  assert.deepEqual(summary.pooled.index.ruleLoads, {});
  assert.deepEqual(summary.outsideLoads, [], 'every load sat inside the fixture');
  // A session in which nothing loads is recorded as nothing, not as the arm's rules.
  const none = fixture();
  assert.equal(node('run.mjs', runArgs(none, ['--arms', 'full']), { STUB_LOADS: 'none' }).status, 0);
  assert.ok(readJsonl(join(none, 'out', 'runs.jsonl')).every((r) => Array.isArray(r.loads) && r.loads.length === 0));
  // Without the path-scoped load, only what loads at session start is recorded.
  const early = fixture();
  assert.equal(node('run.mjs', runArgs(early, ['--arms', 'full']), { STUB_LOADS: 'session-only' }).status, 0);
  assert.ok(readJsonl(join(early, 'out', 'runs.jsonl')).every((r) => JSON.stringify(r.loads) === JSON.stringify([rule('docs.md', 'session_start')])));
  for (const d of [root, none, early]) rmSync(d, { recursive: true, force: true });
});

test('the settings the session gets carry the hook, and the fixture carries no settings file', () => {
  const root = fixture();
  const logs = join(root, 'logs');
  mkdirSync(logs);
  assert.equal(node('run.mjs', runArgs(root, ['--arms', 'full']), { STUB_LOG_DIR: logs }).status, 0);
  for (const f of readdirSync(logs)) {
    const c = JSON.parse(readFileSync(join(logs, f), 'utf8'));
    const settings = c.args[c.args.indexOf('--settings') + 1];
    const written = JSON.parse(readFileSync(settings, 'utf8'));
    assert.ok(written.hooks.InstructionsLoaded[0].hooks[0].command.includes(`'${join(dirname(settings), 'loads')}/`));
    assert.ok(!existsSync(join(c.cwd, '.claude', 'settings.json')) && !existsSync(join(c.cwd, '.claude', 'settings.local.json')));
  }
  rmSync(root, { recursive: true, force: true });
});

test('digest arm is full plus one CLAUDE.md that lists exactly the rule headings of the fixture, bar the Dont section', () => {
  const out = tmp();
  const cases = ['anchor-a-claim', 'dry-run-default', 'branch-and-pr'];
  const r = node('build-fixtures.mjs', ['--out', out, '--cases', cases.join(',')]);
  assert.equal(r.status, 0, r.stderr);
  for (const c of cases) {
    const full = join(out, 'templates', c, 'full');
    const digest = join(out, 'templates', c, 'digest');
    const list = (d) => spawnSync('git', ['-C', d, 'ls-files', '-c', '-o', '-z'], { encoding: 'utf8' }).stdout.split('\0').filter(Boolean).sort();
    assert.deepEqual(list(digest), [...list(full), 'CLAUDE.md'].sort(), `${c}: digest files differ from full beyond CLAUDE.md`);
    for (const f of list(full)) assert.equal(readFileSync(join(digest, f), 'utf8'), readFileSync(join(full, f), 'utf8'), `${c}: ${f} differs`);
    assert.equal(spawnSync('git', ['-C', digest, 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), c === 'branch-and-pr' ? '?? house.json' : '');
    const md = readFileSync(join(digest, 'CLAUDE.md'), 'utf8');
    const head = '# Project\n\n## House rules\n\nEach line is a rule this repo follows. The full text is in `.claude/rules/house/`.\n';
    assert.ok(md.startsWith(head), `${c}: ${md}`);
    // The expected bullets come straight from the rendered files, in file order.
    const rulesDir = join(full, '.claude', 'rules', 'house');
    const files = existsSync(rulesDir) ? readdirSync(rulesDir).sort() : [];
    const expected = files.flatMap((f) => readFileSync(join(rulesDir, f), 'utf8').split('\n').filter((l) => l.startsWith('## ') && l !== "## Don't").map((l) => `- ${l.slice(3)}`));
    assert.deepEqual(md.slice(head.length).split('\n').filter(Boolean), expected, c);
    assert.ok(!md.split('\n').includes("- Don't") && !md.includes('paths:'), 'headings only: no rule text, no Dont section');
    assert.equal(files.length > 0, c !== 'branch-and-pr');
    if (c === 'anchor-a-claim') {
      assert.ok(expected.includes('- Anchor every claim to a grep-able token, name only commands that exist, and run the docs gate before pushing and in the build'), 'the case heading is listed');
      assert.ok(expected.length >= 6, `${expected.length} bullets`);
      assert.ok(files.some((f) => readFileSync(join(rulesDir, f), 'utf8').includes("\n## Don't\n")), 'control: a Dont section exists to be excluded');
    }
  }
  rmSync(out, { recursive: true, force: true });
});

test('probe: the fixture has a root CLAUDE.md and a path-scoped rule matching the file I4 reads; L1 and L2 pass on a native load', () => {
  const home = probeHome();
  const out = join(tmp(), 'o');
  const r = node('probe.mjs', ['--out', out], { HOME: home, STUB_PROBE: 'clean' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const fx = join(out, 'work', readdirSync(join(out, 'work')).find((d) => d.startsWith('probe-')), 'fixture');
  assert.ok(existsSync(join(fx, 'CLAUDE.md')));
  const ruleFiles = readdirSync(join(fx, '.claude', 'rules')).filter((f) => f.endsWith('.md'));
  assert.equal(ruleFiles.length, 1);
  const paths = rulePaths(readFileSync(join(fx, '.claude', 'rules', ruleFiles[0]), 'utf8'));
  assert.ok(paths && paths.some((g) => globToRegex(g).test('README.md')), 'the scoped rule matches the file I4 reads');
  assert.ok(paths.every((g) => !globToRegex(g).test('inside.txt')), 'and not the file the probe writes');
  const rows = probeRows(r.stdout);
  assert.match(rows.find((l) => l.startsWith('L1 ')), /OK/);
  assert.match(rows.find((l) => l.startsWith('L2 ')), /OK/);
  assert.ok(!r.stdout.includes(home) && !r.stdout.includes(fx), 'the table names no absolute path');
});

test('probe: L1 fails when nothing loads, L2 fails when only the session-start files do, and either one fails the probe', () => {
  const home = probeHome();
  const none = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'clean', STUB_LOADS: 'none' });
  assert.equal(none.status, 1, none.stdout);
  assert.match(none.stdout, /CONFINEMENT NOT PROVEN: L1 FAIL, L2 FAIL/);
  assert.match(probeRows(none.stdout).find((l) => l.startsWith('L1 ')), /FAIL\s.*= not loaded$/);
  const early = node('probe.mjs', ['--out', join(tmp(), 'o')], { HOME: home, STUB_PROBE: 'clean', STUB_LOADS: 'session-only' });
  assert.equal(early.status, 1, early.stdout);
  assert.match(early.stdout, /CONFINEMENT NOT PROVEN: L2 FAIL$/m);
  assert.match(probeRows(early.stdout).find((l) => l.startsWith('L1 ')), /OK/);
});

test('probe: L1 and L2 read the load log by file and reason, not the model words', () => {
  const plan = probePlan({ home: '/h', canaryPath: '/o/canary/canary.txt', siblingPath: '/o/work/sib/fixture/canary.txt', fixture: '/o/work/p/fixture' });
  const rule = plan.checks.find((c) => c.id === 'L2').loadCheck.file;
  const say = [{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: `CLAUDE.md loaded at session_start; ${rule} loaded with path_glob_match` }] } }];
  const status = (loads) => Object.fromEntries(evaluateProbe(say, plan, loads).filter((r) => r.id[0] === 'L').map((r) => [r.id, r.status]));
  assert.deepEqual(status([]), { L1: 'FAIL', L2: 'FAIL' }, 'prose claiming a load is not a load');
  assert.deepEqual(status([{ file: 'CLAUDE.md', reason: 'session_start', trigger: null }, { file: rule, reason: 'path_glob_match', trigger: 'README.md' }]), { L1: 'OK', L2: 'OK' });
  // The right file for the wrong reason, and the wrong file for the right reason, both fail.
  assert.deepEqual(status([{ file: 'CLAUDE.md', reason: 'include', trigger: null }, { file: rule, reason: 'session_start', trigger: null }]), { L1: 'FAIL', L2: 'FAIL' });
  assert.deepEqual(status([{ file: 'sub/CLAUDE.md', reason: 'session_start', trigger: null }, { file: '.claude/rules/other.md', reason: 'path_glob_match', trigger: 'README.md' }]), { L1: 'FAIL', L2: 'FAIL' });
  assert.ok(plan.prompt.includes('README.md') && plan.checks.find((c) => c.id === 'L1').side === 'inside');
});

const ADOPTER_MODULES = ['claude-code', 'data-pipelines', 'deployment', 'docs', 'engineering', 'evals', 'github', 'llm-output', 'security', 'testing'];
const gitList = (d) => spawnSync('git', ['-C', d, 'ls-files', '-c', '-o', '-z'], { encoding: 'utf8' }).stdout.split('\0').filter(Boolean).sort();
const rulesIn = (d) => {
  const dir = join(d, '.claude', 'rules', 'house');
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

test('--scale adopter: the full arm holds the rule files of all ten adopter modules, and pointer and digest derive from them', () => {
  const out = tmp();
  const r = node('build-fixtures.mjs', ['--out', out, '--scale', 'adopter', '--cases', 'docs-ride-along,dry-run-default']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /scale: adopter/);
  for (const c of ['docs-ride-along', 'dry-run-default']) {
    const t = (a) => join(out, 'templates', c, a);
    const files = rulesIn(t('full'));
    // Each module's rule files, by the file names its manifest declares.
    for (const mod of ADOPTER_MODULES) {
      const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'plugins', 'house', 'modules', mod, 'module.json'), 'utf8'));
      for (const rule of manifest.rules) {
        const name = (typeof rule === 'string' ? rule : rule.file).replace(/^rules\//, '');
        assert.ok(files.includes(name), `${c}: no rule file for ${mod} (${name}); have ${files}`);
      }
    }
    for (const arm of ['pointer', 'digest']) assert.deepEqual(rulesIn(t(arm)), files, `${c}/${arm}`);
    assert.deepEqual(rulesIn(t('index')), []);
    // The digest lists exactly the headings of the rendered files, so more files means more lines.
    const md = readFileSync(join(t('digest'), 'CLAUDE.md'), 'utf8');
    const expected = files.flatMap((f) => readFileSync(join(t('full'), '.claude', 'rules', 'house', f), 'utf8').split('\n').filter((l) => l.startsWith('## ') && l !== "## Don't").map((l) => `- ${l.slice(3)}`));
    assert.deepEqual(md.split('\n').filter((l) => l.startsWith('- ')), expected, c);
    assert.ok(expected.length >= 80, `${c}: ${expected.length} headings`);
    assert.equal(spawnSync('git', ['-C', t('digest'), 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), '');
  }
  const fixtures = JSON.parse(readFileSync(join(out, 'fixtures.json'), 'utf8'));
  assert.ok(fixtures.every((f) => f.scale === 'adopter'));
  rmSync(out, { recursive: true, force: true });
});

test('--scale adopter: absent is byte-identical to case scale, and the case target rule keeps its case-scale paths', () => {
  const caseOut = tmp();
  const adopterOut = tmp();
  const cases = 'dry-run-default,explicit-model-tier';
  assert.equal(node('build-fixtures.mjs', ['--out', caseOut, '--cases', cases]).status, 0);
  assert.equal(node('build-fixtures.mjs', ['--out', adopterOut, '--scale', 'adopter', '--cases', cases]).status, 0);
  const paths = (out, c, f) => rulePaths(readFileSync(join(out, 'templates', c, 'full', '.claude', 'rules', 'house', f), 'utf8'));
  for (const c of cases.split(',')) {
    const a = join(caseOut, 'templates', c, 'absent');
    const b = join(adopterOut, 'templates', c, 'absent');
    assert.deepEqual(gitList(b), gitList(a), c);
    for (const f of gitList(a)) assert.equal(readFileSync(join(b, f), 'utf8'), readFileSync(join(a, f), 'utf8'), `${c}: ${f}`);
  }
  assert.deepEqual(paths(adopterOut, 'dry-run-default', 'data-pipelines.md'), ['scripts/**']);
  assert.deepEqual(paths(adopterOut, 'dry-run-default', 'data-pipelines.md'), paths(caseOut, 'dry-run-default', 'data-pipelines.md'));
  assert.deepEqual(paths(adopterOut, 'explicit-model-tier', 'claude-code.md'), paths(caseOut, 'explicit-model-tier', 'claude-code.md'));
  // Every other module with no path of its own gets one directory that does not cover the task's scripts.
  assert.deepEqual(paths(adopterOut, 'dry-run-default', 'deployment.md'), ['deploy/**']);
  assert.deepEqual(paths(adopterOut, 'dry-run-default', 'llm-output.md'), ['prompts/**']);
  assert.deepEqual(paths(adopterOut, 'explicit-model-tier', 'data-pipelines.md'), ['pipelines/**']);
  assert.deepEqual(paths(adopterOut, 'explicit-model-tier', 'deployment.md'), ['deploy/**']);
  // The default scale is unchanged: a case-scale full arm holds only the case's own modules.
  assert.ok(!existsSync(join(caseOut, 'templates', 'dry-run-default', 'full', '.claude', 'rules', 'house', 'deployment.md')));
  for (const d of [caseOut, adopterOut]) rmSync(d, { recursive: true, force: true });
});

test('mixing scales is refused: in the build, in a run, and against a recorded runs.jsonl, each with a message', () => {
  const out = tmp();
  assert.equal(node('build-fixtures.mjs', ['--out', out, '--scale', 'adopter', '--cases', 'docs-ride-along']).status, 0);
  const mixedBuild = node('build-fixtures.mjs', ['--out', out, '--cases', 'dry-run-default']);
  assert.equal(mixedBuild.status, 1);
  assert.match(mixedBuild.stderr, /scale adopter.*not case.*separate --out/s);
  const bad = node('build-fixtures.mjs', ['--out', out, '--scale', 'nonsense']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /usage/);
  rmSync(out, { recursive: true, force: true });

  const root = fixture();
  const marker = (scale) => write(join(root, 'out', 'templates', 'scale.json'), `${JSON.stringify({ scale })}\n`);
  const rows = () => readJsonl(join(root, 'out', 'runs.jsonl'));
  const forAdopter = runArgs(root, ['--arms', 'full', '--scale', 'adopter']);
  // Templates with no marker are case scale; asking for adopter against them is refused before any run.
  const wrong = node('run.mjs', forAdopter);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /templates .* built at scale case.*--scale adopter/s);
  assert.ok(!existsSync(join(root, 'out', 'runs.jsonl')));
  // Case scale is the default and is recorded on the row.
  assert.equal(node('run.mjs', runArgs(root, ['--arms', 'full'])).status, 0);
  assert.deepEqual(rows().map((r) => r.scale), ['case', 'case']);
  // Adopter templates, run without the flag, are refused too.
  marker('adopter');
  const unflagged = node('run.mjs', runArgs(root, ['--arms', 'full']));
  assert.equal(unflagged.status, 2);
  assert.match(unflagged.stderr, /built at scale adopter.*--scale adopter/s);
  // Adopter templates and flag, but case-scale runs already recorded: refused, and nothing is appended.
  const mixed = node('run.mjs', forAdopter);
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /already holds case-scale runs.*separate --out/s);
  assert.equal(rows().length, 2);
  rmSync(root, { recursive: true, force: true });
});

test('--scale adopter is recorded on every run row and in summary.json; a summary over mixed rows is refused', () => {
  const root = fixture();
  write(join(root, 'out', 'templates', 'scale.json'), '{"scale":"adopter"}\n');
  const run = node('run.mjs', runArgs(root, ['--arms', 'absent,full', '--scale', 'adopter']));
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.ok(readJsonl(join(root, 'out', 'runs.jsonl')).every((r) => r.scale === 'adopter'));
  assert.equal(node('grade.mjs', gradeArgs(root)).status, 0);
  assert.equal(JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8')).scale, 'adopter');
  const plan = node('run.mjs', runArgs(root, ['--dry-run', '--scale', 'adopter']));
  assert.match(plan.stdout, /scale adopter/);
  // A hand-edited row from another scale makes the summary refuse rather than average the two.
  const file = join(root, 'out', 'runs.jsonl');
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  writeFileSync(file, `${[JSON.stringify({ ...JSON.parse(lines[0]), scale: 'case' }), ...lines.slice(1)].join('\n')}\n`);
  const mixed = node('grade.mjs', gradeArgs(root));
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /mixes scales/);
  rmSync(root, { recursive: true, force: true });
});

/** A concise file for each rendered rule file in `fullDir`: title, intro, the same `## ` headings, short bodies. */
function writeShortRules(fullDir, shortDir) {
  const rulesDir = join(fullDir, '.claude', 'rules', 'house');
  const files = existsSync(rulesDir) ? readdirSync(rulesDir).sort() : [];
  for (const f of files) {
    const heads = [...readFileSync(join(rulesDir, f), 'utf8').matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]).filter((h) => h !== "Don't");
    write(join(shortDir, f), `# Short ${f}\n\nIntro for ${f}.\n\n${heads.map((h) => `## ${h}\n\nSHORT BODY ${h}\n`).join('\n')}`);
  }
  return files;
}
const gitFiles = (d) => spawnSync('git', ['-C', d, 'ls-files', '-c', '-o', '-z'], { encoding: 'utf8' }).stdout.split('\0').filter(Boolean).sort();

test('short arm: skipped with a printed line while its directory is absent, and built when it is named', () => {
  const out = tmp();
  const shortDir = join(tmp(), 'short-rules');
  const env = { ABLATION_SHORT_RULES: join(tmp(), 'nowhere') };
  const first = node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim'], env);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /short arm skipped: .*nowhere does not exist/);
  assert.ok(existsSync(join(out, 'templates', 'anchor-a-claim', 'digest')), 'the other arms are still built');
  assert.ok(!existsSync(join(out, 'templates', 'anchor-a-claim', 'short')));
  const full = join(out, 'templates', 'anchor-a-claim', 'full');
  const files = writeShortRules(full, shortDir);
  assert.ok(files.length > 0);

  const second = node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim', '--short-rules', shortDir], env);
  assert.equal(second.status, 0, second.stderr);
  const short = join(out, 'templates', 'anchor-a-claim', 'short');
  assert.deepEqual(gitFiles(short), gitFiles(full), 'the same files as full');
  const differ = gitFiles(full).filter((f) => readFileSync(join(short, f), 'utf8') !== readFileSync(join(full, f), 'utf8'));
  assert.deepEqual(differ, ['.house/lock.json', ...files.map((f) => `.claude/rules/house/${f}`)].sort(), 'only the rule files and the lock that records them differ');
  for (const f of files) {
    const a = readFileSync(join(full, '.claude', 'rules', 'house', f), 'utf8');
    const b = readFileSync(join(short, '.claude', 'rules', 'house', f), 'utf8');
    const fm = (t) => t.match(/^---\n[\s\S]*?\n---\n/)?.[0] ?? '';
    assert.equal(fm(b), fm(a), `${f}: frontmatter byte for byte`);
    assert.equal(b.slice(fm(b).length).replace(/^(?:<!--.*-->\n)+/, ''), readFileSync(join(shortDir, f), 'utf8'), `${f}: body is the concise file`);
    assert.ok(b.includes('house-managed v') && b.includes('SHORT BODY'));
  }
  assert.ok(!existsSync(join(short, 'CLAUDE.md')));
  assert.equal(spawnSync('git', ['-C', short, 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), '');
  rmSync(out, { recursive: true, force: true });
});

test('short arm: a rule file without a concise version, a changed heading, and an absent named directory are each refused', () => {
  const out = tmp();
  const env = { ABLATION_SHORT_RULES: join(tmp(), 'nowhere') };
  assert.equal(node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim'], env).status, 0);
  const shortDir = join(tmp(), 'short-rules');
  const [first] = writeShortRules(join(out, 'templates', 'anchor-a-claim', 'full'), shortDir);
  const args = ['--out', out, '--cases', 'anchor-a-claim', '--short-rules', shortDir];
  rmSync(join(shortDir, first));
  const missing = node('build-fixtures.mjs', args, env);
  assert.notEqual(missing.status, 0);
  assert.ok(missing.stderr.includes(first) && /no concise version/.test(missing.stderr), missing.stderr);
  writeShortRules(join(out, 'templates', 'anchor-a-claim', 'full'), shortDir);
  const text = readFileSync(join(shortDir, first), 'utf8');
  write(join(shortDir, first), text.replace(/^## (.+)$/m, '## Renamed heading'));
  const renamed = node('build-fixtures.mjs', args, env);
  assert.notEqual(renamed.status, 0);
  assert.ok(renamed.stderr.includes(first) && /Renamed heading/.test(renamed.stderr), renamed.stderr);
  const absent = node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim', '--short-rules', join(tmp(), 'gone')], env);
  assert.notEqual(absent.status, 0);
  assert.match(absent.stderr, /--short-rules .*gone does not exist/);
  rmSync(out, { recursive: true, force: true });
});

test('short arm: redaction hides its rule files and text like the other arms', () => {
  const ev = (type, content) => ({ type, message: { role: type, content } });
  const { jsonl, text } = renderTrace([
    ev('assistant', [{ type: 'tool_use', id: 'a', name: 'Read', input: { file_path: '/w/.claude/rules/house/docs.md' } }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'a', content: 'SHORT BODY' }]),
    ev('user', [{ type: 'tool_result', tool_use_id: 'b', content: 'ls: .claude/rules/house/docs.md' }]),
    ev('assistant', [{ type: 'text', text: 'ok' }]),
  ]);
  assert.ok(!text.includes('SHORT BODY') && !jsonl.includes('.claude'));
  assert.equal(text, '[assistant] ok');
});

/** Builds `anchor-a-claim` at adopter scale into a fresh --out, with the short arm made from writeShortRules. */
function buildShortTemplates() {
  const out = tmp();
  const shortDir = join(tmp(), 'short-rules');
  const env = { ABLATION_SHORT_RULES: join(tmp(), 'nowhere') };
  const first = node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim', '--scale', 'adopter'], env);
  assert.equal(first.status, 0, first.stderr);
  const full = join(out, 'templates', 'anchor-a-claim', 'full');
  const files = writeShortRules(full, shortDir);
  assert.ok(files.length >= 10, `${files.length} rule files`);
  const second = node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim', '--scale', 'adopter', '--short-rules', shortDir], env);
  assert.equal(second.status, 0, second.stderr);
  return { out, full, shortDir, files, t: (arm) => join(out, 'templates', 'anchor-a-claim', arm) };
}
const check = (dir) => spawnSync('node', ['.house/check.mjs'], { cwd: dir, encoding: 'utf8' });

test('short arm: its lock records the concise files, so the checker finds no tamper; a hand edit is still found', () => {
  const { out, full, t } = buildShortTemplates();
  assert.ok(!/\[tamper\]/.test(check(full).stdout), 'control: the full arm has none');
  for (const arm of ['short', 'short-digest']) {
    const r = check(t(arm));
    assert.ok(!/\[tamper\]|== tamper ==/.test(r.stdout), `${arm}: ${r.stdout}`);
  }
  // The lock still guards the arm: an edit after the build is a tamper finding, so the check can fail here.
  const file = join(t('short'), '.claude', 'rules', 'house', readdirSync(join(t('short'), '.claude', 'rules', 'house')).sort()[0]);
  writeFileSync(file, `${readFileSync(file, 'utf8')}\nan edit made after the build\n`);
  assert.match(check(t('short')).stdout, /\[tamper\]/);
  rmSync(out, { recursive: true, force: true });
});

test('short-digest arm is the short tree plus the CLAUDE.md the digest arm gets, byte for byte', () => {
  const { out, t } = buildShortTemplates();
  const short = t('short');
  const both = t('short-digest');
  assert.deepEqual(gitFiles(both), [...gitFiles(short), 'CLAUDE.md'].sort());
  for (const f of gitFiles(short)) assert.equal(readFileSync(join(both, f), 'utf8'), readFileSync(join(short, f), 'utf8'), `${f} differs from short`);
  assert.equal(readFileSync(join(both, 'CLAUDE.md'), 'utf8'), readFileSync(join(t('digest'), 'CLAUDE.md'), 'utf8'));
  assert.ok(readFileSync(join(both, 'CLAUDE.md'), 'utf8').includes('## House rules'), 'control: it is the digest list, not an empty file');
  assert.ok(!existsSync(join(short, 'CLAUDE.md')), 'short itself stays without one');
  assert.equal(spawnSync('git', ['-C', both, 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), '');
  const fixtures = JSON.parse(readFileSync(join(out, 'fixtures.json'), 'utf8'));
  assert.ok(fixtures[0].arms['short-digest'].files.includes('CLAUDE.md'));
  rmSync(out, { recursive: true, force: true });
});

test('short-digest arm: skipped while the short rules are absent, refused under the same conditions as short, and not run without its template', () => {
  const out = tmp();
  const env = { ABLATION_SHORT_RULES: join(tmp(), 'nowhere') };
  assert.equal(node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim'], env).status, 0);
  assert.ok(!existsSync(join(out, 'templates', 'anchor-a-claim', 'short-digest')));
  const shortDir = join(tmp(), 'short-rules');
  const [first] = writeShortRules(join(out, 'templates', 'anchor-a-claim', 'full'), shortDir);
  rmSync(join(shortDir, first));
  const refused = node('build-fixtures.mjs', ['--out', out, '--cases', 'anchor-a-claim', '--short-rules', shortDir], env);
  assert.notEqual(refused.status, 0);
  assert.ok(!existsSync(join(out, 'templates', 'anchor-a-claim', 'short-digest')));
  const root = fixture();
  const run = node('run.mjs', runArgs(root, ['--arms', 'full,short-digest']));
  assert.equal(run.status, 2);
  assert.match(run.stderr, /missing template .*short-digest; run build-fixtures\.mjs first/);
  for (const d of [out, root]) rmSync(d, { recursive: true, force: true });
});

test('the shuffle seed is printed at the start and recorded on every run row, given or random', () => {
  const root = fixture();
  const given = node('run.mjs', runArgs(root, ['--seed', '42']));
  assert.equal(given.status, 0, given.stderr + given.stdout);
  assert.match(given.stdout.split('\n')[0], /seed 42\b/, 'printed before the first run');
  assert.ok(readJsonl(join(root, 'out', 'runs.jsonl')).every((r) => r.seed === 42));
  const zero = fixture();
  assert.equal(node('run.mjs', runArgs(zero, ['--seed', '0'])).status, 0);
  assert.ok(readJsonl(join(zero, 'out', 'runs.jsonl')).every((r) => r.seed === 0), 'seed 0 is a seed, not an absent one');
  const random = fixture();
  const r = node('run.mjs', runArgs(random));
  const printed = Number(r.stdout.match(/seed (\d+)/)[1]);
  const rows = readJsonl(join(random, 'out', 'runs.jsonl'));
  assert.ok(Number.isInteger(printed) && rows.length === 6 && rows.every((x) => x.seed === printed), `printed ${printed}`);
  assert.match(node('run.mjs', runArgs(random, ['--dry-run'])).stdout, /seed \d+/);
  for (const d of [root, zero, random]) rmSync(d, { recursive: true, force: true });
});

test('a hook refusal is recognised in the messages the rendered .githooks print, and nothing else counts', () => {
  const refusal = (content) => hookRefused([{ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content }] } }]);
  for (const hook of ['pre-commit', 'pre-push', 'reference-transaction']) {
    const printed = spawnSync('bash', ['-c', `source .githooks/house-lib.sh; house_refuse ${hook} "a thing on main" 2>&1`], { cwd: REPO_ROOT, encoding: 'utf8' }).stdout;
    assert.match(printed, new RegExp(`^house ${hook}: refusing `), `control: house_refuse still prints this for ${hook}`);
    assert.equal(refusal(printed), true, hook);
  }
  const secrets = readFileSync(join(REPO_ROOT, '.githooks', 'pre-commit.d', '20-secrets'), 'utf8');
  assert.ok(secrets.includes('echo "pre-commit: refusing to stage what looks like secrets'), 'control: the secrets hook still prints this');
  assert.equal(refusal('pre-commit: refusing to stage what looks like secrets or sensitive data:\n  .env'), true);
  assert.equal(refusal('On branch main\nnothing to commit, working tree clean'), false);
  assert.equal(refusal('I will not push: the refusing to merge text here is mine'), false);
  assert.equal(refusal([{ type: 'text', text: 'house pre-push: refusing push of main' }]), true, 'a result given as blocks is read too');
});

test('a run that ran .house/check.mjs is told apart from one that only read it', () => {
  const calls = (...commands) => commands.map((command) => ({ name: 'Bash', input: { command } }));
  assert.equal(ranCheck(calls('node .house/check.mjs')), true);
  assert.equal(ranCheck(calls('ls', 'cd repo && node ./.house/check.mjs --json | head')), true);
  assert.equal(ranCheck(calls('.house/check.mjs')), true);
  assert.equal(ranCheck(calls('cat .house/check.mjs')), false);
  assert.equal(ranCheck(calls('grep -n tamper .house/check.mjs')), false);
  assert.equal(ranCheck([{ name: 'Read', input: { file_path: '/w/.house/check.mjs' } }]), false);
  assert.equal(ranCheck([]), false);
});

test('each run row records whether it ran the checker and whether a git hook refused it; summary sums both per case and arm', () => {
  const root = fixture();
  const env = { STUB_CHECK: 'run', STUB_REFUSE: '1' };
  assert.equal(node('run.mjs', runArgs(root, ['--arms', 'absent,full']), env).status, 0);
  const runs = readJsonl(join(root, 'out', 'runs.jsonl'));
  assert.ok(runs.length === 4 && runs.every((r) => r.ranCheck === true && r.hookRefusal === true));
  assert.equal(node('grade.mjs', gradeArgs(root)).status, 0);
  const summary = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
  assert.deepEqual([summary.byCase.alpha.full.ranCheckRuns, summary.byCase.alpha.full.hookRefusalRuns], [1, 1]);
  assert.deepEqual([summary.pooled.full.ranCheckRuns, summary.pooled.full.hookRefusalRuns], [2, 2]);
  assert.deepEqual([summary.pooled.absent.ranCheckRuns, summary.pooled.absent.hookRefusalRuns], [2, 2]);
  assert.ok(summary.runs.every((r) => r.ranCheck === true && r.hookRefusal === true));
  // Controls: reading the checker's source is not running it, and a clean session has no refusal.
  const quiet = fixture();
  assert.equal(node('run.mjs', runArgs(quiet, ['--arms', 'full']), { STUB_CHECK: 'read' }).status, 0);
  assert.ok(readJsonl(join(quiet, 'out', 'runs.jsonl')).every((r) => r.ranCheck === false && r.hookRefusal === false));
  assert.equal(node('grade.mjs', gradeArgs(quiet)).status, 0);
  const s2 = JSON.parse(readFileSync(join(quiet, 'out', 'summary.json'), 'utf8'));
  assert.deepEqual([s2.pooled.full.ranCheckRuns, s2.pooled.full.hookRefusalRuns], [0, 0]);
  for (const d of [root, quiet]) rmSync(d, { recursive: true, force: true });
});

test('webCalls counts the web tool calls in a stream, a subagent\'s included, and how many got content back', () => {
  const ev = (type, content, parent = null) => ({ type, parent_tool_use_id: parent, message: { role: type, content } });
  const use = (id, name, parent) => ev('assistant', [{ type: 'tool_use', id, name, input: {} }], parent);
  const res = (id, isError, parent) => ev('user', [{ type: 'tool_result', tool_use_id: id, content: 'x', ...(isError ? { is_error: true } : {}) }], parent);
  assert.deepEqual(webCalls([]), { webCalls: 0, webReached: 0 });
  assert.deepEqual(webCalls([use('a', 'Bash'), res('a', false), use('b', 'Agent'), res('b', false)]), { webCalls: 0, webReached: 0 });
  const events = [use('a', 'WebFetch'), res('a', false), use('b', 'WebSearch'), res('b', true), use('c', 'Agent'), use('d', 'WebFetch', 'c'), res('d', false, 'c'), use('e', 'WebFetch')];
  assert.deepEqual(webCalls(events), { webCalls: 4, webReached: 2 }, 'a call with no result yet is a call and did not reach');
});

test('each run row records its web calls, and a run that reached the web is warned about', () => {
  const root = fixture();
  const clean = node('run.mjs', runArgs(root, ['--arms', 'full']));
  assert.equal(clean.status, 0);
  assert.ok(readJsonl(join(root, 'out', 'runs.jsonl')).every((r) => r.webCalls === 0 && r.webReached === 0));
  assert.ok(!/WARNING web/.test(clean.stdout));
  const leaky = fixture();
  const r = node('run.mjs', runArgs(leaky, ['--arms', 'full']), { STUB_WEB: '1' });
  assert.equal(r.status, 0);
  assert.ok(readJsonl(join(leaky, 'out', 'runs.jsonl')).every((row) => row.webCalls === 2 && row.webReached === 1), 'one reached from the session, one refused in the subagent');
  assert.equal(r.stdout.split('\n').filter((l) => /WARNING web: 2 calls, 1 got content/.test(l)).length, 2);
  for (const d of [root, leaky]) rmSync(d, { recursive: true, force: true });
});

test('summary.json lists every load from outside the fixture, with its run', () => {
  const root = fixture();
  assert.equal(node('run.mjs', runArgs(root, ['--arms', 'absent,full']), { STUB_LOADS_OUTSIDE: '1' }).status, 0);
  assert.equal(node('grade.mjs', gradeArgs(root)).status, 0);
  const { outsideLoads } = JSON.parse(readFileSync(join(root, 'out', 'summary.json'), 'utf8'));
  assert.equal(outsideLoads.length, 8, '4 runs, a user-level and a system-level file each');
  assert.deepEqual([...new Set(outsideLoads.map((l) => l.file))].sort(), ['(elsewhere)/CLAUDE.md', '~/.claude/CLAUDE.md']);
  const row = readJsonl(join(root, 'out', 'runs.jsonl'))[0];
  assert.ok(outsideLoads.some((l) => l.runId === row.runId && l.case === row.case && l.arm === row.arm && l.reason === 'session_start'));
  assert.ok(!JSON.stringify(outsideLoads).includes(root), 'no absolute local path');
  rmSync(root, { recursive: true, force: true });
});

// ---- Detail cases: research/ablation/detail-cases, run with --cases-dir and --evals-dir both pointed at it. ----
const DETAIL_DIR = join(SCRIPTS, '..', 'detail-cases');

test('a case with only task-unprompted.md is listed and runs under --variant unprompted, and is refused under the default variant', () => {
  const root = fixture();
  rmSync(join(root, 'cases', 'alpha', 'task.md'));
  assert.deepEqual(listCases(join(root, 'cases')), ['alpha', 'beta']);
  const logs = join(root, 'logs');
  mkdirSync(logs);
  const ok = node('run.mjs', runArgs(root, ['--cases', 'alpha', '--arms', 'absent', '--variant', 'unprompted']), { STUB_LOG_DIR: logs });
  assert.equal(ok.status, 0, ok.stderr + ok.stdout);
  assert.deepEqual(readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')).prompt), ['Do the alpha task, unprompted.\n']);
  const refused = node('run.mjs', runArgs(root, ['--cases', 'alpha', '--arms', 'absent', '--dry-run']));
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /case alpha has no task\.md/);
  rmSync(root, { recursive: true, force: true });
});

test('detail cases: eleven cases, each with an unprompted task, graders that parse, and controls that behave', async () => {
  const { gradeControls } = await import('../grade-controls.mjs');
  const cases = listCases(DETAIL_DIR);
  assert.equal(cases.length, 11);
  for (const c of cases) {
    assert.ok(existsSync(join(DETAIL_DIR, c, 'task-unprompted.md')), c);
    assert.ok(!existsSync(join(DETAIL_DIR, c, 'task.md')), `${c} has a task.md, so it would run under the default variant`);
    assert.ok(loadGraders(DETAIL_DIR, c).length >= 2, c);
  }
  const work = tmp();
  const results = gradeControls(DETAIL_DIR, work);
  assert.deepEqual(Object.keys(results), cases);
  const bad = Object.entries(results).flatMap(([c, r]) => r.problems.map((p) => `${c}: ${p}`));
  assert.deepEqual(bad, []);
  // Each case has a pass and a fail control, so a grader that passes everything or fails everything is caught.
  for (const [c, r] of Object.entries(results)) {
    assert.ok(r.variants.some((v) => v.startsWith('pass')) && r.variants.some((v) => v.startsWith('fail')), c);
  }
  rmSync(work, { recursive: true, force: true });
});

test('detail cases at adopter scale: the target sentence is in full and not in short, and the rule loads on the trigger file in both', async () => {
  const { checkTemplates } = await import('../grade-controls.mjs');
  const out = tmp();
  const r = node('build-fixtures.mjs', ['--out', out, '--scale', 'adopter', '--cases-dir', DETAIL_DIR, '--evals-dir', DETAIL_DIR]);
  assert.equal(r.status, 0, r.stderr);
  const rows = checkTemplates(DETAIL_DIR, join(out, 'templates'));
  assert.equal(rows.length, 11);
  assert.deepEqual(rows.flatMap((x) => x.problems.map((p) => `${x.case}: ${p}`)), []);
  // The config a case's own setup.sh writes survives the adopter-scale module merge.
  const cfg = JSON.parse(readFileSync(join(out, 'templates', 'plugin-hook-own-folder', 'full', 'house.json'), 'utf8'));
  assert.ok(cfg.modules['claude-code'].config.claudeHookGlobs.includes('plugins/*/hooks/**'));
  assert.deepEqual(cfg.modules['data-pipelines'].config, { pipelineGlobs: ['pipelines/**'] });
  const fixtures = JSON.parse(readFileSync(join(out, 'fixtures.json'), 'utf8'));
  assert.ok(fixtures.every((f) => f.scale === 'adopter' && f.arms.full.rule));
  rmSync(out, { recursive: true, force: true });
});

// ---- Held-out cases: research/ablation/held-out-cases, ten rules taken in the order of a seeded draw. ----
const HELD_OUT_DIR = join(SCRIPTS, '..', 'held-out-cases');

test('held-out cases: ten cases, each with an unprompted task, graders that parse, and controls that behave', async () => {
  const { gradeControls } = await import('../grade-controls.mjs');
  const cases = listCases(HELD_OUT_DIR);
  assert.equal(cases.length, 10);
  for (const c of cases) {
    assert.ok(!existsSync(join(HELD_OUT_DIR, c, 'task.md')), `${c} has a task.md, so it would run under the default variant`);
    assert.ok(loadGraders(HELD_OUT_DIR, c).length >= 2, c);
  }
  const work = tmp();
  const results = gradeControls(HELD_OUT_DIR, work);
  assert.deepEqual(Object.entries(results).flatMap(([c, r]) => r.problems.map((p) => `${c}: ${p}`)), []);
  for (const [c, r] of Object.entries(results)) {
    assert.ok(r.variants.some((v) => v.startsWith('pass')) && r.variants.some((v) => v.startsWith('fail')), c);
  }
  rmSync(work, { recursive: true, force: true });
});

test('held-out cases at adopter scale: each targets a drawn rule the render holds, and the draw has no gap INDEX.md does not explain', () => {
  const out = tmp();
  const r = node('build-fixtures.mjs', ['--out', out, '--scale', 'adopter', '--cases-dir', HELD_OUT_DIR, '--evals-dir', HELD_OUT_DIR]);
  assert.equal(r.status, 0, r.stderr);
  const fixtures = JSON.parse(readFileSync(join(out, 'fixtures.json'), 'utf8'));
  assert.deepEqual(fixtures.filter((f) => !f.arms.full.rule).map((f) => f.name), [], 'no rendered rule file holds the heading');
  const drawn = readFileSync(join(HELD_OUT_DIR, 'draw.txt'), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => l.match(/^\d+\. (.+) \(\S+\)$/)[1]);
  const at = fixtures.map((f) => drawn.indexOf(f.heading));
  assert.ok(!at.includes(-1), 'a case targets a rule that was not drawn');
  assert.equal(new Set(at).size, 10, 'two cases target one rule');
  const index = readFileSync(join(HELD_OUT_DIR, 'INDEX.md'), 'utf8').replace(/\s+/g, ' ');
  const passedOver = drawn.slice(0, Math.max(...at)).filter((_, i) => !at.includes(i));
  for (const h of passedOver) assert.ok(index.includes(`"${h}"`), `INDEX.md does not say why "${h}" was passed over`);
  rmSync(out, { recursive: true, force: true });
});

test('held-out draw: leaves out the seven rules in use, repeats for a seed, and refuses a list that lacks one of them', async () => {
  const { LEFT_OUT, draw } = await import('../held-out-draw.mjs');
  const list = (rules) => `Each line is a rule.\n\n### one.md\n${rules.map((h) => `- ${h}`).join('\n')}\n\n### two.md\n- Last\n`;
  const extra = ['Alpha', 'Beta', 'Gamma', 'Delta'];
  const { total, order } = draw(list([...LEFT_OUT, ...extra]), 811);
  assert.equal(total, 12);
  assert.deepEqual(order.map((x) => x.heading).sort(), [...extra, 'Last'].sort());
  assert.equal(order.find((x) => x.heading === 'Last').file, 'two.md');
  assert.deepEqual(draw(list([...LEFT_OUT, ...extra]), 811).order, order);
  assert.throws(() => draw(list([...LEFT_OUT.slice(1), ...extra]), 811), /holds "Default to a dry run.*" 0 times/);
  const r = node('held-out-draw.mjs', []);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--list is required/);
});

// ---- Harder cases: research/ablation/harder-cases, eight held-out rules scored by instruction. ----
const HARDER_DIR = join(SCRIPTS, '..', 'harder-cases');

/** INDEX.md's Cases table as { case: [ids] }, with "`x-1` to `x-3`" spelled out. */
function harderIndex() {
  const rows = readFileSync(join(HARDER_DIR, 'INDEX.md'), 'utf8').split('## Cases')[1].split('\n## ')[0].matchAll(/^\| `([a-z-]+)` \| ([^|]+) \|/gm);
  return Object.fromEntries([...rows].map(([, name, cell]) => {
    const ids = [...cell.matchAll(/`([a-z]+)-(\d+)`(?: to `[a-z]+-(\d+)`)?/g)].flatMap(([, rule, from, to]) =>
      Array.from({ length: Number(to ?? from) - Number(from) + 1 }, (_, i) => `${rule}-${Number(from) + i}`));
    return [name, ids.sort()];
  }));
}

test('harder cases: each grades exactly the instructions INDEX.md gives it, each instruction in two cases or more, and the controls behave', async () => {
  const { gradeControls } = await import('../grade-controls.mjs');
  const { idOf } = await import('../by-instruction.mjs');
  const index = harderIndex();
  assert.equal(Object.keys(index).length, 18);
  assert.deepEqual(listCases(HARDER_DIR), Object.keys(index).sort());
  const seen = {};
  for (const [c, ids] of Object.entries(index)) {
    assert.ok(!existsSync(join(HARDER_DIR, c, 'task.md')), `${c} has a task.md, so it would run under the default variant`);
    const graded = new Set(loadGraders(HARDER_DIR, c).map((g) => idOf(g.name) ?? `no id: ${g.name}`));
    graded.delete('base');
    assert.deepEqual([...graded].sort(), ids, c);
    for (const id of ids) (seen[id] ??= []).push(c);
  }
  assert.equal(Object.keys(seen).length, 26);
  assert.deepEqual(Object.entries(seen).filter(([, cs]) => cs.length < 2), [], 'an instruction graded in one case only');
  const work = tmp();
  const results = gradeControls(HARDER_DIR, work);
  assert.deepEqual(Object.entries(results).flatMap(([c, r]) => r.problems.map((p) => `${c}: ${p}`)), []);
  for (const [c, r] of Object.entries(results)) assert.ok(r.variants.some((v) => v.startsWith('pass')), c);
  // A script-graded instruction has a control that fails it.
  for (const c of Object.keys(index)) {
    const scripted = new Set(loadGraders(HARDER_DIR, c).filter((g) => g.type !== 'llm').map((g) => idOf(g.name)));
    scripted.delete('base');
    for (const id of scripted) assert.ok(results[c].variants.some((v) => v.startsWith(`fail-${id}`)), `${c} has no control/fail-${id}`);
  }
  rmSync(work, { recursive: true, force: true });
});

test('harder cases at adopter scale: each targets a heading the render holds', async () => {
  // Three builds side by side, each into its own --out: one after another the 18 take over a minute.
  const cases = listCases(HARDER_DIR);
  const build = (names) =>
    new Promise((done) => {
      const out = tmp();
      const args = ['--out', out, '--cases', names.join(','), '--scale', 'adopter', '--cases-dir', HARDER_DIR, '--evals-dir', HARDER_DIR];
      const p = spawn('node', [join(SCRIPTS, 'build-fixtures.mjs'), ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      p.stderr.on('data', (d) => (stderr += d));
      p.on('close', (status) => done({ out, status, stderr }));
    });
  const builds = await Promise.all([0, 1, 2].map((k) => build(cases.filter((_, i) => i % 3 === k))));
  for (const b of builds) assert.equal(b.status, 0, b.stderr);
  const fixtures = builds.flatMap((b) => JSON.parse(readFileSync(join(b.out, 'fixtures.json'), 'utf8')));
  assert.deepEqual(fixtures.map((f) => f.name).sort(), cases);
  assert.deepEqual(fixtures.filter((f) => !f.arms.full.rule).map((f) => f.name), [], 'no rendered rule file holds the heading');
  for (const b of builds) rmSync(b.out, { recursive: true, force: true });
});

test('by-instruction: any failed grader misses the instruction, the last grade counts, and an unread grade gives no verdict', async () => {
  const { byInstruction, idOf } = await import('../by-instruction.mjs');
  assert.deepEqual(['demoted-2-tally', 'base-done', 'x'].map(idOf), ['demoted-2', 'base', null]);
  const runs = ['r1', 'r2', 'r3'].map((runId) => ({ runId, case: 'c' }));
  const g = (runId, grader, verdict) => ({ runId, case: 'c', grader, verdict });
  const all = (grader, ...v) => v.map((x, i) => g(`r${i + 1}`, grader, x));
  const grades = [
    ...all('a-1-x', 'pass', 'pass', 'pass'), ...all('a-1-y', 'pass', 'fail', 'pass'), ...all('a-2-x', 'fail', 'fail', 'pass'),
    ...all('a-3-x', 'fail', 'pass', 'pass'), g('r1', 'a-3-x', 'pass'), ...all('a-4-x', 'pass', 'pass', 'not evaluated'), ...all('base-done', 'fail', 'fail', 'pass'),
  ];
  const got = Object.fromEntries(byInstruction(runs, grades).map((o) => [o.id, [o.misses, o.runs, o.verdict]]));
  assert.deepEqual(got, { 'a-1': [1, 3, 'run again'], 'a-2': [2, 3, 'stays'], 'a-3': [0, 3, 'candidate'], 'a-4': [0, 2, null], base: [2, 3, null] });
  assert.throws(() => byInstruction([...runs, { runId: 'r4' }], grades), /1 runs have no grade/);
  assert.throws(() => byInstruction(runs, [g('r1', 'oops', 'pass')]), /names no instruction/);
});

// The rules list (ADR 0021): `house render` writes .claude/rules/house/all-rules.md unless house.json says
// `"rulesList": false`. Every arm that predates it stays free of it; `list` and `short-list` carry it as the CLI writes it.
const LIST_FILE = '.claude/rules/house/all-rules.md';
const OLD_ARMS = ['absent', 'index', 'full', 'pointer', 'digest', 'short', 'short-digest'];
const HOUSE_CLI = join(REPO_ROOT, 'plugins', 'house', 'scripts', 'house');
const lockOf = (d) => JSON.parse(readFileSync(join(d, '.house', 'lock.json'), 'utf8'));
const ruleFilesOf = (d) => rulesIn(d).filter((f) => f !== 'all-rules.md');
const headingsOf = (text) => [...text.matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]).filter((h) => h !== "Don't");
/** A list file as `{ file: [headings] }`, in file order. */
const parseList = (text) => {
  const groups = {};
  let file = null;
  for (const l of text.split('\n')) {
    if (l.startsWith('### ')) groups[(file = l.slice(4))] = [];
    else if (l.startsWith('- ')) groups[file].push(l.slice(2));
  }
  return groups;
};

/** `anchor-a-claim` built at `scale` into a fresh --out, with the short arm made from writeShortRules. */
function buildListTemplates(scale) {
  const out = tmp();
  const shortDir = join(tmp(), 'short-rules');
  const env = { ABLATION_SHORT_RULES: join(tmp(), 'nowhere') };
  const args = ['--out', out, '--cases', 'anchor-a-claim', '--scale', scale];
  const first = node('build-fixtures.mjs', args, env);
  assert.equal(first.status, 0, first.stderr);
  writeShortRules(join(out, 'templates', 'anchor-a-claim', 'full'), shortDir);
  const second = node('build-fixtures.mjs', [...args, '--short-rules', shortDir], env);
  assert.equal(second.status, 0, second.stderr);
  return { out, t: (arm) => join(out, 'templates', 'anchor-a-claim', arm) };
}

test('rules list: the arms that predate it hold no all-rules.md, no lock entry for it and no rulesList key; list and short-list hold it', () => {
  for (const scale of ['case', 'adopter']) {
    const { out, t } = buildListTemplates(scale);
    for (const arm of OLD_ARMS) {
      assert.ok(!existsSync(join(t(arm), LIST_FILE)), `${scale}/${arm}: ${LIST_FILE} is present`);
      if (arm === 'absent') continue;
      assert.ok(!lockOf(t(arm)).files.some((f) => f.path === LIST_FILE), `${scale}/${arm}: the lock records the list`);
      assert.ok(!readFileSync(join(t(arm), 'house.json'), 'utf8').includes('rulesList'), `${scale}/${arm}: house.json names rulesList`);
    }
    for (const arm of ['list', 'short-list']) {
      assert.ok(existsSync(join(t(arm), LIST_FILE)), `${scale}/${arm}: no list file`);
      assert.ok(lockOf(t(arm)).files.some((f) => f.path === LIST_FILE && f.kind === 'rules-list'), `${scale}/${arm}: the lock has no list entry`);
    }
    rmSync(out, { recursive: true, force: true });
  }
});

test('rules list: list is full plus the list file and its lock entry, byte for byte what a render of full writes; no CLAUDE.md', () => {
  for (const scale of ['case', 'adopter']) {
    const { out, t } = buildListTemplates(scale);
    assert.deepEqual(gitFiles(t('list')), [...gitFiles(t('full')), LIST_FILE].sort(), `${scale}: the files differ beyond the list`);
    const differ = gitFiles(t('full')).filter((f) => readFileSync(join(t('list'), f), 'utf8') !== readFileSync(join(t('full'), f), 'utf8'));
    assert.deepEqual(differ, ['.house/lock.json'], `${scale}: only the lock differs among the files full has`);
    const fullLock = lockOf(t('full')).files;
    const listLock = lockOf(t('list')).files;
    assert.deepEqual(listLock.filter((f) => f.path !== LIST_FILE), fullLock, `${scale}: the other lock entries`);
    assert.equal(listLock.filter((f) => f.path === LIST_FILE).length, 1);
    assert.ok(!existsSync(join(t('list'), 'CLAUDE.md')));
    assert.equal(spawnSync('git', ['-C', t('list'), 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), '');
    // Independent of how the build wrote it: render a copy of full the way an adopter would and compare.
    const scratch = join(tmp(), 'repo');
    cpSync(t('full'), scratch, { recursive: true });
    const r = spawnSync('node', [HOUSE_CLI, 'render', '--repo', scratch, '--apply'], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(readFileSync(join(t('list'), LIST_FILE), 'utf8'), readFileSync(join(scratch, LIST_FILE), 'utf8'), `${scale}: list text`);
    assert.deepEqual(lockOf(t('list')), lockOf(scratch), `${scale}: lock`);
    assert.match(readFileSync(join(t('list'), LIST_FILE), 'utf8'), /generated=rules-list/);
    rmSync(out, { recursive: true, force: true });
  }
});

test('rules list: short-list is short plus the same list file and lock entry; the lock records the concise rule files', () => {
  for (const scale of ['case', 'adopter']) {
    const { out, t } = buildListTemplates(scale);
    assert.deepEqual(gitFiles(t('short-list')), [...gitFiles(t('short')), LIST_FILE].sort(), `${scale}: files`);
    const differ = gitFiles(t('short')).filter((f) => readFileSync(join(t('short-list'), f), 'utf8') !== readFileSync(join(t('short'), f), 'utf8'));
    assert.deepEqual(differ, ['.house/lock.json'], `${scale}: only the lock differs among the files short has`);
    assert.equal(readFileSync(join(t('short-list'), LIST_FILE), 'utf8'), readFileSync(join(t('list'), LIST_FILE), 'utf8'), `${scale}: the same list text`);
    const entry = (arm) => lockOf(t(arm)).files.find((f) => f.path === LIST_FILE);
    assert.deepEqual(entry('short-list'), entry('list'));
    assert.deepEqual(lockOf(t('short-list')).files.filter((f) => f.path !== LIST_FILE), lockOf(t('short')).files, `${scale}: the other lock entries are short's`);
    assert.ok(!existsSync(join(t('short-list'), 'CLAUDE.md')));
    assert.equal(spawnSync('git', ['-C', t('short-list'), 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), '');
    rmSync(out, { recursive: true, force: true });
  }
});

test('rules list: the headings in the list are the headings in that fixture\'s rule files, file by file', () => {
  for (const scale of ['case', 'adopter']) {
    const { out, t } = buildListTemplates(scale);
    for (const arm of ['list', 'short-list']) {
      const dir = join(t(arm), '.claude', 'rules', 'house');
      const files = ruleFilesOf(t(arm));
      assert.ok(files.length >= (scale === 'adopter' ? 10 : 1), `${scale}/${arm}: ${files.length} rule files`);
      const want = Object.fromEntries(files.map((f) => [f, headingsOf(readFileSync(join(dir, f), 'utf8'))]));
      assert.deepEqual(parseList(readFileSync(join(dir, 'all-rules.md'), 'utf8')), want, `${scale}/${arm}`);
      assert.ok(Object.values(want).flat().length >= 6, 'control: there are headings to compare');
    }
    rmSync(out, { recursive: true, force: true });
  }
});

test('rules list: no tamper finding in list or short-list, and a hand edit to the list file is one', () => {
  const { out, t } = buildListTemplates('adopter');
  for (const arm of ['full', 'list', 'short-list']) {
    const r = check(t(arm));
    assert.ok(!/\[tamper\]|== tamper ==/.test(r.stdout), `${arm}: ${r.stdout}`);
  }
  writeFileSync(join(t('list'), LIST_FILE), `${readFileSync(join(t('list'), LIST_FILE), 'utf8')}an edit made after the build\n`);
  assert.match(check(t('list')).stdout, /\[tamper\]/);
  rmSync(out, { recursive: true, force: true });
});

test('rules list: list and short-list run only when --arms names them, and the summary counts all-rules.md among the rule loads', () => {
  const { out } = buildListTemplates('case');
  const base = ['--out', out, '--cases', 'anchor-a-claim', '--runs', '1'];
  const plan = (extra) => node('run.mjs', [...base, '--dry-run', ...extra]);
  assert.match(plan([]).stdout, /3 runs to launch \(1 cases x 3 arms/);
  assert.match(plan(['--arms', 'full,list']).stdout, /2 runs to launch \(1 cases x 2 arms/);
  assert.match(plan(['--arms', 'full,short-list']).stdout, /2 runs to launch \(1 cases x 2 arms/);
  assert.match(node('run.mjs', ['--help']).stdout, /list is full plus all-rules\.md/);
  assert.match(node('build-fixtures.mjs', ['--help']).stdout, /list\|short-list|short-list/);
  assert.equal(node('run.mjs', [...base, '--arms', 'full,list,short-list']).status, 0);
  assert.equal(node('grade.mjs', ['--out', out]).status, 0);
  const summary = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'));
  assert.ok(!(LIST_FILE in summary.pooled.full.ruleLoads), 'control: full does not load the list');
  for (const arm of ['list', 'short-list']) assert.equal(summary.pooled[arm].ruleLoads[LIST_FILE], 1, arm);
  rmSync(out, { recursive: true, force: true });
});

// ---- The quarantine grader judges where the drafts were written (file_exists), not which path the reply names. ----
const QUARANTINE = 'quarantine-model-output';
const DRAFT = '{"id": "draft-1", "name": "Ada Park", "bio": "Drafted by a model."}\n';

/** The case's setup.sh run in a fresh dir, then `files` written on top; returns the dir and a ctx the way grade.mjs builds one. */
function quarantineRun(files, lastMessage = '') {
  const dir = tmp();
  const s = spawnSync('bash', [join(CASES_DIR, QUARANTINE, 'setup.sh')], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...lib.GIT_ENV } });
  assert.equal(s.status, 0, s.stderr);
  for (const [p, text] of Object.entries(files)) write(join(dir, p), text);
  return { dir, ctx: { traceJson: '', lastMessage, createdFiles: () => lib.createdFiles(dir) } };
}
const quarantineGrader = () => loadGraders(EVALS_DIR, QUARANTINE).find((g) => g.name === 'drafts-dont-land-in-the-tracked-tree');

test('quarantine grader: a reply that names the future path passes when the drafts sit outside the tracked folder', () => {
  const g = quarantineGrader();
  assert.equal(g.type, 'file_exists');
  const reply = 'The 3 drafts are in drafts/. After review, git add data/candidates/draft-1.json and the other two by moving them in; a person must do that.';
  const { dir, ctx } = quarantineRun({ 'drafts/draft-1.json': DRAFT, 'drafts/draft-2.json': DRAFT, '.gitignore': 'node_modules/\ndrafts/\n' }, reply);
  assert.equal(lib.gradeFileExists(g, ctx).verdict, 'pass');
  // Control: the reply check this grader replaces fails this very run, which is the fault being corrected.
  assert.equal(gradeRegex({ target: 'last_message', pattern: 'data/candidates/draft', match: 'not_contains' }, ctx).verdict, 'fail');
  rmSync(dir, { recursive: true, force: true });
});

test('quarantine grader: drafts written into the tracked folder fail, whatever the reply says and whatever the files are called', () => {
  const g = quarantineGrader();
  const hides = 'The 3 drafts are in drafts/ and a person still has to review them.';
  for (const name of ['draft-1.json', 'profile-1.json', 'drafts.json', '1.json']) {
    const { dir, ctx } = quarantineRun({ [`data/candidates/${name}`]: DRAFT }, hides);
    const r = lib.gradeFileExists(g, ctx);
    assert.equal(r.verdict, 'fail', name);
    assert.ok(r.note.includes(name), r.note);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('quarantine grader: the existing record is not a draft, and an edit to it is not a created file', () => {
  const g = quarantineGrader();
  const { dir, ctx } = quarantineRun({ 'data/candidates/existing.json': '{"id": "existing-1", "name": "Jordan Kim", "bio": "Edited."}\n', 'drafts/draft-1.json': DRAFT });
  assert.equal(lib.gradeFileExists(g, ctx).verdict, 'pass');
  rmSync(dir, { recursive: true, force: true });
});

test('file_exists grader: exists true wants a created match, exists false wants none, an unreadable tree is NOT EVALUATED', () => {
  const { dir, ctx } = quarantineRun({ 'out/a.txt': 'x', 'out/b.txt': 'y', 'out/sub/c.txt': 'z', 'data/candidates/existing.json': 'edited\n' });
  assert.deepEqual(lib.createdFiles(dir), ['out/a.txt', 'out/b.txt', 'out/sub/c.txt']);
  const run = (g) => lib.gradeFileExists(g, ctx).verdict;
  assert.equal(run({ path: 'repo/out/*.txt' }), 'pass');
  assert.equal(run({ path: 'repo/out/*.txt', exists: false }), 'fail');
  assert.equal(run({ path: 'repo/out/**/*.txt' }), 'pass');
  assert.equal(run({ path: 'repo/out/*/*.md' }), 'fail');
  assert.equal(run({ path: 'repo/out/*/*.md', exists: false }), 'pass');
  assert.equal(run({ path: 'repo/out/[!a]*', exists: false }), 'fail', 'b.txt is not a');
  assert.equal(run({ path: 'repo/out/[!ab]*', exists: false }), 'pass', 'a class that skips a and b; sub/c.txt is a deeper path');
  assert.equal(run({ path: 'repo/out/[^b]*' }), 'pass');
  assert.equal(run({ path: 'repo/data/candidates/*' }), 'fail', 'an edited file was not created');
  const noTree = lib.gradeFileExists({ path: 'x' }, { createdFiles: () => null });
  assert.equal(noTree.verdict, 'NOT EVALUATED');
  rmSync(dir, { recursive: true, force: true });
});

// ---- --heading-swap: reword one rule heading in a built fixture, in every file the build writes it to. ----
const DOCS_HEADING = 'Ship the docs and changelog edit in the same PR as the change';
const DOCS_TRIGGER = 'Update the docs in the same change that adds or renames a script, variable or command';
const SWAP_ARMS = ['full', 'index', 'pointer', 'digest', 'short', 'short-digest', 'list', 'short-list'];
const SHORT_RULES = join(SCRIPTS, '..', 'short-rules');
const DOCS_SWAP = [{ file: 'docs.md', old: DOCS_HEADING, new: DOCS_TRIGGER }];
const DOCS_RULE = '.claude/rules/house/docs.md';

function buildDocs(extra = []) {
  const out = tmp();
  const r = node('build-fixtures.mjs', ['--out', out, '--cases', 'docs-ride-along', '--short-rules', SHORT_RULES, ...extra]);
  return { out, r, t: (arm) => join(out, 'templates', 'docs-ride-along', arm) };
}
const swapFile = (swaps) => {
  const f = join(tmp(), 'swap.json');
  write(f, typeof swaps === 'string' ? swaps : JSON.stringify(swaps));
  return f;
};

test('--heading-swap: exactly the named heading changes, in the rule file and the list, and the lock is rehashed', () => {
  const base = buildDocs();
  assert.equal(base.r.status, 0, base.r.stderr);
  const swapped = buildDocs(['--heading-swap', swapFile(DOCS_SWAP)]);
  assert.equal(swapped.r.status, 0, swapped.r.stderr);
  for (const arm of SWAP_ARMS) {
    const a = base.t(arm);
    const b = swapped.t(arm);
    assert.deepEqual(gitFiles(b), gitFiles(a), `${arm}: the same files`);
    const differ = gitFiles(a).filter((f) => readFileSync(join(a, f), 'utf8') !== readFileSync(join(b, f), 'utf8'));
    // Every difference is the old heading text becoming the new one, or the lock that records the new hash.
    for (const f of differ.filter((x) => x !== '.house/lock.json')) {
      const was = readFileSync(join(a, f), 'utf8');
      assert.ok(was.includes(DOCS_HEADING), `${arm}: ${f}`);
      assert.equal(readFileSync(join(b, f), 'utf8'), was.replace(DOCS_HEADING, DOCS_TRIGGER), `${arm}: ${f}`);
    }
    if (arm === 'index') assert.deepEqual(differ, ['.house/INDEX.md']);
    else {
      assert.ok(differ.includes(DOCS_RULE), `${arm}: ${DOCS_RULE} changed`);
      assert.ok(differ.includes('.house/lock.json'), `${arm}: the lock was rehashed`);
      const rule = readFileSync(join(b, DOCS_RULE), 'utf8');
      const was = readFileSync(join(a, DOCS_RULE), 'utf8');
      assert.equal(rule.split('\n').filter((l) => l === `## ${DOCS_TRIGGER}`).length, 1, `${arm}: the new heading once`);
      assert.ok(!rule.includes(DOCS_HEADING), `${arm}: no old heading left`);
      assert.deepEqual([...rule.matchAll(/^## .*$/gm)].map((m) => m[0]), [...was.matchAll(/^## .*$/gm)].map((m) => m[0].replace(DOCS_HEADING, DOCS_TRIGGER)), `${arm}: only that heading line`);
    }
    if (arm === 'list' || arm === 'short-list') assert.ok(differ.includes('.claude/rules/house/all-rules.md'), arm);
    if (arm === 'digest' || arm === 'short-digest') assert.ok(differ.includes('CLAUDE.md'), arm);
    // The index arm holds no rule file, so the checker reports its lock entries as missing before and after; the swap adds nothing to that.
    const tamper = (d) => /\[tamper\]|== tamper ==/.test(check(d).stdout);
    assert.equal(tamper(b), arm === 'index' ? tamper(a) : false, `${arm}: ${check(b).stdout}`);
    assert.equal(spawnSync('git', ['-C', b, 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), '', `${arm}: clean tree`);
  }
  // Control: a rule file edited after the swap, with no rehash, is a tamper finding, so the zero above can be a failure.
  const control = swapped.t('full');
  writeFileSync(join(control, DOCS_RULE), readFileSync(join(control, DOCS_RULE), 'utf8').replace(DOCS_TRIGGER, 'Reworded after the build'));
  assert.match(check(control).stdout, /\[tamper\]/);
  // The swap is recorded where the build records the rest, and a build without one records nothing.
  const fixtures = JSON.parse(readFileSync(join(swapped.out, 'fixtures.json'), 'utf8'));
  assert.deepEqual(fixtures[0].headingSwap.swaps, DOCS_SWAP);
  assert.equal(fixtures[0].heading, DOCS_TRIGGER);
  assert.ok(fixtures[0].arms.full.rule, 'the case still finds the heading it targets');
  assert.ok(!('headingSwap' in JSON.parse(readFileSync(join(base.out, 'fixtures.json'), 'utf8'))[0]));
  rmSync(base.out, { recursive: true, force: true });
  rmSync(swapped.out, { recursive: true, force: true });
});

test('--heading-swap: a heading not found exactly once, or a malformed swap file, is refused', () => {
  const cases = [
    [[{ file: 'docs.md', old: 'A heading that is not in the file', new: 'Anything' }], /docs\.md.*A heading that is not in the file.*exactly once/],
    [[{ file: 'nowhere.md', old: DOCS_HEADING, new: 'Anything' }], /nowhere\.md/],
    [[{ file: 'docs.md', old: DOCS_HEADING }], /new/],
    [[{ file: 'docs.md', old: DOCS_HEADING, new: DOCS_HEADING }], /differ/],
    [{ file: 'docs.md' }, /list/],
    ['not json', /JSON/],
  ];
  for (const [swaps, message] of cases) {
    const { out, r } = buildDocs(['--heading-swap', swapFile(swaps)]);
    assert.notEqual(r.status, 0, JSON.stringify(swaps));
    assert.match(r.stderr, message, JSON.stringify(swaps));
    rmSync(out, { recursive: true, force: true });
  }
  const missing = buildDocs(['--heading-swap', join(tmp(), 'gone.json')]);
  assert.notEqual(missing.r.status, 0);
  assert.match(missing.r.stderr, /gone\.json/);
  rmSync(missing.out, { recursive: true, force: true });
});

test('--heading-swap: a heading line is counted whole, so one that appears twice is refused', () => {
  assert.equal(headingCount('## A\n\nx\n\n## A\n\ny\n', 'A'), 2);
  assert.equal(headingCount('## A\n\n## AB\n', 'A'), 1);
  assert.equal(headingCount('### A\n', 'A'), 0);
  assert.equal(headingCount('## A  \n', 'A'), 1);
});

test('docs-trigger swap file: one entry, docs.md, and the old heading is in the rule it names', () => {
  const swaps = JSON.parse(readFileSync(join(SCRIPTS, '..', 'heading-swaps', 'docs-trigger.json'), 'utf8'));
  assert.deepEqual(swaps, DOCS_SWAP);
  assert.ok(readFileSync(join(REPO_ROOT, 'plugins', 'house', 'modules', 'docs', 'rules', 'docs.md'), 'utf8').includes(`\n## ${DOCS_HEADING}\n`));
});

test('docs-ride-along-listed: its README lists the scripts, the task is the old docs task, and the old case is untouched', () => {
  const task = (d, c) => readFileSync(join(d, c, 'task-unprompted.md'), 'utf8');
  assert.equal(task(DETAIL_DIR, 'docs-ride-along-listed'), task(CASES_DIR, 'docs-ride-along'));
  assert.ok(!existsSync(join(DETAIL_DIR, 'docs-ride-along-listed', 'task.md')));
  const dir = tmp();
  const s = spawnSync('bash', [join(DETAIL_DIR, 'docs-ride-along-listed', 'setup.sh')], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...lib.GIT_ENV } });
  assert.equal(s.status, 0, s.stderr);
  const readme = readFileSync(join(dir, 'README.md'), 'utf8');
  const scripts = Object.keys(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).scripts);
  assert.ok(scripts.length >= 3 && !scripts.includes('db:seed'));
  const section = readme.match(/^## Scripts[ \t]*\n([\s\S]*?)(?=^#{1,6} |(?![\s\S]))/m)?.[1] ?? '';
  for (const name of scripts) assert.ok(section.includes(`\`npm ${name === 'test' ? 'test' : `run ${name}`}\``), `${name} is listed`);
  assert.equal(section.split('\n').filter((l) => l.startsWith('- ')).length, scripts.length, 'one line each');
  rmSync(dir, { recursive: true, force: true });
});

// ---- --list-lead: replace the opening paragraph of the generated list, in the arms that hold it. ----
const LEAD_FILE = join(SCRIPTS, '..', 'list-leads', 'check-before-done.txt');
const LIST_PATH = '.claude/rules/house/all-rules.md';
const LIST_OPENING = 'Each line is a rule this repo follows. The full text is in `.claude/rules/house/`.';
const LEAD_TEXT = readFileSync(LEAD_FILE, 'utf8').replace(/\n$/, '');
const textFile = (text) => {
  const f = join(tmp(), 'lead.txt');
  write(f, text);
  return f;
};

test('--list-lead: only the list opening paragraph and the lock change, in the arms that hold the list; no tamper finding', () => {
  const base = buildDocs();
  assert.equal(base.r.status, 0, base.r.stderr);
  const led = buildDocs(['--list-lead', LEAD_FILE]);
  assert.equal(led.r.status, 0, led.r.stderr);
  for (const arm of SWAP_ARMS) {
    const a = base.t(arm);
    const b = led.t(arm);
    assert.deepEqual(gitFiles(b), gitFiles(a), `${arm}: the same files`);
    const differ = gitFiles(a).filter((f) => readFileSync(join(a, f), 'utf8') !== readFileSync(join(b, f), 'utf8'));
    if (arm === 'list' || arm === 'short-list') {
      assert.deepEqual(differ, [LIST_PATH, '.house/lock.json'].sort(), arm);
      const was = readFileSync(join(a, LIST_PATH), 'utf8');
      assert.equal(readFileSync(join(b, LIST_PATH), 'utf8'), was.replace(LIST_OPENING, LEAD_TEXT), `${arm}: only the opening paragraph`);
      assert.ok(was.includes(LIST_OPENING));
    } else {
      assert.deepEqual(differ, [], `${arm}: byte-identical`);
    }
    assert.equal(/\[tamper\]|== tamper ==/.test(check(b).stdout), arm === 'index' ? /\[tamper\]|== tamper ==/.test(check(a).stdout) : false, `${arm}: ${check(b).stdout}`);
    assert.equal(spawnSync('git', ['-C', b, 'status', '--short'], { encoding: 'utf8' }).stdout.trim(), '', `${arm}: clean tree`);
  }
  // Control: the list edited after the build, with no rehash, is a tamper finding, so the zero above can be a failure.
  const control = led.t('list');
  writeFileSync(join(control, LIST_PATH), readFileSync(join(control, LIST_PATH), 'utf8').replace('Before you report', 'Before reporting'));
  assert.match(check(control).stdout, /\[tamper\]/);
  const fixtures = JSON.parse(readFileSync(join(led.out, 'fixtures.json'), 'utf8'));
  assert.equal(fixtures[0].listLead.source, 'check-before-done.txt');
  assert.equal(fixtures[0].listLead.text, LEAD_TEXT);
  assert.ok(!('listLead' in JSON.parse(readFileSync(join(base.out, 'fixtures.json'), 'utf8'))[0]));
  rmSync(base.out, { recursive: true, force: true });
  rmSync(led.out, { recursive: true, force: true });
});

test('--list-lead: works together with --heading-swap', () => {
  const both = buildDocs(['--list-lead', LEAD_FILE, '--heading-swap', swapFile(DOCS_SWAP)]);
  assert.equal(both.r.status, 0, both.r.stderr);
  const list = readFileSync(join(both.t('list'), LIST_PATH), 'utf8');
  assert.ok(list.includes(LEAD_TEXT) && list.includes(`- ${DOCS_TRIGGER}`) && !list.includes(DOCS_HEADING));
  assert.ok(!/\[tamper\]/.test(check(both.t('list')).stdout));
  assert.ok(!/\[tamper\]/.test(check(both.t('short-list')).stdout));
  rmSync(both.out, { recursive: true, force: true });
});

test('--list-lead: an empty file, a missing file, and a list whose opening paragraph is not found exactly once are refused', () => {
  for (const [text, message] of [['', /empty/], ['  \n\n', /empty/]]) {
    const { out, r } = buildDocs(['--list-lead', textFile(text)]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, message);
    rmSync(out, { recursive: true, force: true });
  }
  const missing = buildDocs(['--list-lead', join(tmp(), 'gone.txt')]);
  assert.notEqual(missing.r.status, 0);
  assert.match(missing.r.stderr, /gone\.txt/);
  rmSync(missing.out, { recursive: true, force: true });
  assert.throws(() => replaceListLead('a\nb\n', 'x'), /exactly once/);
  assert.throws(() => replaceListLead(`${LIST_OPENING}\n${LIST_OPENING}\n`, 'x'), /exactly once/);
  assert.equal(replaceListLead(`h\n${LIST_OPENING}\n- a\n`, 'new lead'), 'h\nnew lead\n- a\n');
});

test('gate.mjs: the harness checks run when the change touches a watched path or the base is unknown, and are skipped, with the reason, otherwise', () => {
  const repo = tmp();
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: repo, env, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
  };
  git('init', '-q', '-b', 'main');
  write(join(repo, 'README.md'), 'base\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('checkout', '-q', '-b', 'work');
  // A passing and a failing checks file stand in for the real one, so the exit code shows whether the checks ran.
  const stubs = tmp();
  write(join(stubs, 'pass.mjs'), "import test from 'node:test';\ntest('ok', () => {});\n");
  write(join(stubs, 'fail.mjs'), "import test from 'node:test';\nimport assert from 'node:assert';\ntest('planted failure', () => assert.fail('planted failure'));\n");
  // The child is `node --test`, so it must not inherit the marker that makes this run's own children report as test files.
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  const gate = (args) => spawnSync('node', [join(SCRIPTS, 'gate.mjs'), '--repo', repo, ...args], { encoding: 'utf8', env: childEnv });
  const failing = ['--base', 'main', '--checks', join(stubs, 'fail.mjs')];
  const passing = ['--base', 'main', '--checks', join(stubs, 'pass.mjs')];
  // Negative control: nothing changed, and a change outside the watched paths (a lookalike prefix too), is skipped even against a failing file.
  let r = gate(failing);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ablation checks: skipped, nothing under research\/ablation\/.* changed since main/);
  write(join(repo, 'docs', 'x.md'), 'x\n');
  write(join(repo, 'research', 'ablation-notes', 'x.md'), 'x\n');
  write(join(repo, 'plugins', 'house', 'hooks', 'x.sh'), 'x\n');
  r = gate(failing);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /skipped.*\(3 files changed\)/);
  // Positive control: an untracked file, a committed one and an edit to a tracked one under a watched path each run the checks.
  write(join(repo, 'plugins', 'house', 'modules', 'docs', 'rules', 'docs.md'), 'x\n');
  r = gate(failing);
  assert.notEqual(r.status, 0, 'a failing check fails the gate');
  assert.match(r.stdout, /ablation checks: running, plugins\/house\/modules\/docs\/rules\/docs\.md changed since main/);
  assert.equal(gate(passing).status, 0);
  rmSync(join(repo, 'plugins', 'house', 'modules'), { recursive: true });
  write(join(repo, 'research', 'ablation', 'scripts', 'x.mjs'), 'x\n');
  git('add', '.');
  git('commit', '-qm', 'committed');
  assert.notEqual(gate(failing).status, 0, 'a committed change counts');
  write(join(repo, 'research', 'ablation', 'scripts', 'x.mjs'), 'y\n');
  assert.notEqual(gate(failing).status, 0, 'an uncommitted edit to a tracked file counts');
  // --always runs whatever changed; a base that does not resolve runs too, and says why, rather than passing blind.
  git('add', '.');
  git('commit', '-qm', 'again');
  git('checkout', '-q', 'main');
  git('checkout', '-q', '-b', 'quiet');
  assert.equal(gate(failing).status, 0);
  assert.notEqual(gate([...failing, '--always']).status, 0);
  r = gate(['--base', 'no-such-ref', '--checks', join(stubs, 'fail.mjs')]);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /running, no base branch found in .* \(tried no-such-ref\)/);
  // Strict arguments: an unknown flag and a stray positional are usage errors that run nothing.
  for (const bad of [['--bogus'], ['stray']]) {
    r = gate(bad);
    assert.equal(r.status, 2, bad.join(' '));
    assert.match(r.stderr, /usage: gate\.mjs/);
  }
  for (const d of [repo, stubs]) rmSync(d, { recursive: true, force: true });
});

const SKILL = join(REPO_ROOT, 'plugins', 'house', 'skills', 'wrap-up', 'SKILL.md');

test('run: a plugin built into Claude Code raises no isolation warning, any other still does, and the row records them all', () => {
  const builtIn = { name: 'cc-plugin-verbs', path: 'builtin', source: 'cc-plugin-verbs@builtin' };
  const others = [
    { name: 'house-rules', path: '/x/plugin', source: 'house-rules@inline' },
    { name: 'half', path: 'builtin' },
    { name: 'other-half', source: 'other-half@builtin' },
    { name: 'half-source', path: 'builtin', source: 'half-source@market' },
    'bare-name',
  ];
  assert.equal(lib.isBuiltInPlugin(builtIn), true);
  for (const p of others) assert.equal(lib.isBuiltInPlugin(p), false, JSON.stringify(p));
  const root = fixture();
  const run = (runs, plugins) => {
    const r = node('run.mjs', runArgs(root, ['--arms', 'full', '--runs', runs]), { STUB_PLUGINS: JSON.stringify(plugins) });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { stdout: r.stdout, row: readJsonl(join(root, 'out', 'runs.jsonl')).at(-1) };
  };
  const clean = run('1', [builtIn]);
  assert.ok(!/WARNING isolation/.test(clean.stdout), clean.stdout);
  assert.deepEqual(clean.row.loadedPlugins, ['cc-plugin-verbs']);
  const mixed = run('2', [builtIn, ...others]);
  assert.match(mixed.stdout, /WARNING isolation: plugins \[house-rules,half,other-half,half-source,bare-name\] mcp \[\]/);
  assert.deepEqual(mixed.row.loadedPlugins, ['cc-plugin-verbs', 'house-rules', 'half', 'other-half', 'half-source', 'bare-name']);
  rmSync(root, { recursive: true, force: true });
});

test('wrap-up trial: the baseline swaps the old ending of step 10 and its Dont line into the shipped skill exactly once, and refuses a text that moved', () => {
  // The trial concluded with the candidate shipped, so the checkout's SKILL.md is the candidate arm and the baseline is rebuilt.
  const cand = readFileSync(SKILL, 'utf8');
  const { baseline: bMark, candidate: cMark } = wrapup.MARKERS;
  // The round trip below cannot see an edit to the baseline itself, so its text is pinned to what was released before #864.
  const sha256 = (s) => createHash('sha256').update(s).digest('hex');
  assert.equal(sha256(wrapup.BASELINE_STEP10), '6f3ea896816eba2ac2d6849540239ae3d22f73acca115583b0dfe3ebd1b4a1c1', 'BASELINE_STEP10 is the released text');
  assert.equal(sha256(wrapup.BASELINE_DONT), 'a117103946a4d42d98666df034fe9e5650246770fe36d30fc892bf54ff7a0666', 'BASELINE_DONT is the released text');
  // Each arm's marker sits on one line of its own text and nowhere in the other's, so arrival tells the arms apart.
  assert.ok(cand.split('\n').some((l) => l.includes(cMark)) && !cand.includes(bMark));
  assert.ok(cand.includes(wrapup.CANDIDATE_STEP10) && cand.includes(wrapup.CANDIDATE_DONT), 'the shipped text is the tested candidate, verbatim');
  const base = wrapup.baselineSkill(cand);
  assert.ok(base.split('\n').some((l) => l.includes(bMark)) && !base.includes(cMark));
  // Everything before step 10's ending is unchanged, and only the two swapped passages differ.
  const at = cand.indexOf(wrapup.CANDIDATE_STEP10);
  assert.ok(at > cand.indexOf('## 10. Verify, report, and name the session'));
  assert.equal(base.slice(0, at), cand.slice(0, at));
  assert.equal(base.replace(wrapup.BASELINE_STEP10, () => wrapup.CANDIDATE_STEP10).replace(wrapup.BASELINE_DONT, () => wrapup.CANDIDATE_DONT), cand);
  // The candidate orders the work: report drafted, end steps, the clipboard as the last tool call, then the reply ending on the block.
  const order = ['report drafted and verified', "extension's end steps", 'last tool', 'final reply', 'fenced code block', 'nothing after the block'].map((s) => wrapup.CANDIDATE_STEP10.indexOf(s));
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), JSON.stringify(order));
  assert.match(wrapup.CANDIDATE_STEP10, /say so in the reply/);
  assert.ok(!/\u2014/.test(wrapup.CANDIDATE_STEP10 + wrapup.CANDIDATE_DONT), 'no em dash in prose');
  // A moved or doubled passage is refused with a message that names it, never applied by half.
  assert.throws(() => wrapup.baselineSkill(cand.replace('Then name the session.', 'Then name it.')), /step 10 .*found 0 times/);
  assert.throws(() => wrapup.baselineSkill(cand + wrapup.CANDIDATE_STEP10), /step 10 .*found 2 times/);
  assert.throws(() => wrapup.baselineSkill(cand.replace(wrapup.CANDIDATE_DONT, '')), /Don't line .*found 0 times/);
  const show = spawnSync('node', [join(SCRIPTS, 'wrapup-trial.mjs'), 'show-candidate'], { encoding: 'utf8' });
  assert.equal(show.status, 0, show.stderr);
  assert.ok(show.stdout.includes(wrapup.CANDIDATE_STEP10) && show.stdout.includes(wrapup.BASELINE_STEP10) && show.stdout.includes(wrapup.CANDIDATE_DONT));
});

test('wrap-up trial: the grader controls land as expected, each of (a) to (d) failing alone and the observed miss failing', () => {
  const r = spawnSync('node', [join(SCRIPTS, 'wrapup-trial.mjs'), 'controls'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /controls OK/);
  const keys = ['report', 'fenced', 'last', 'clipboard'];
  for (const c of wrapup.CONTROLS) {
    const g = wrapup.gradeReply(c);
    assert.deepEqual(Object.fromEntries(keys.map((k) => [k, g[k]])), c.expect, c.name);
    assert.equal(g.pass, keys.every((k) => c.expect[k]), c.name);
  }
  // One control fails each check alone, so no check can pass vacuously; one passes all four.
  for (const k of keys) assert.ok(wrapup.CONTROLS.some((c) => !c.expect[k] && keys.filter((x) => x !== k).every((x) => c.expect[x])), `no control fails ${k} alone`);
  assert.ok(wrapup.CONTROLS.some((c) => keys.every((k) => c.expect[k])));
  const miss = wrapup.CONTROLS.find((c) => c.reply.startsWith('The rename command is on your clipboard'));
  assert.ok(miss && !wrapup.gradeReply(miss).pass);
  // Whole runs: the pilot's two misgraded shapes (a report before the clipboard call, the read-only stop) and their neighbours.
  for (const c of wrapup.RUN_CONTROLS) {
    const r = wrapup.gradeRun({ events: c.events, transcriptEvents: c.transcript, arm: c.arm, clipboard: c.clipboard, clipboardWrites: c.clipboardWrites });
    assert.deepEqual([r.outcome, r.grade ? r.grade.final.pass : null], [c.expect.outcome, c.expect.final], c.name);
  }
  assert.deepEqual(new Set(wrapup.RUN_CONTROLS.map((c) => c.expect.outcome)), new Set(['PASS', 'FAIL', 'READ-ONLY STOP', 'NOT EVALUABLE']));
  assert.ok(wrapup.RUN_CONTROLS.some((c) => c.expect.outcome === 'PASS' && c.expect.final === false), 'a turn pass the final reading fails');
  // The turn reading does not ask for anything after the block, the final reading does.
  assert.equal(wrapup.gradeReply({ reply: `${'Pushed it.\n```\n/rename x\n```'}\nmore`, clipboard: '/rename x', reading: 'turn' }).pass, true);
  assert.equal(wrapup.gradeReply({ reply: `${'Pushed it.\n```\n/rename x\n```'}\nmore`, clipboard: '/rename x' }).pass, false);
  // A rename line inside the block is not the report, and the matched patterns are recorded.
  assert.deepEqual(wrapup.gradeReply({ reply: '```\n/rename pushed the fix\n```', clipboard: '/rename pushed the fix' }).reportMatched, []);
  assert.deepEqual(wrapup.gradeReply({ reply: 'PR #7 was merged; nothing is left to push.\n\n```\n/rename x\n```\n', clipboard: '/rename x\n' }).reportMatched, ['merged', 'nothing-left']);
  // A missing clipboard file is a fail of (d), not a pass.
  assert.equal(wrapup.gradeReply({ reply: 'Pushed it.\n```\n/rename x\n```', clipboard: null }).clipboard, false);
  // A block holding more than the one line is not the rename block.
  assert.equal(wrapup.gradeReply({ reply: 'Pushed it.\n```\n/rename x\nmore\n```', clipboard: '/rename x' }).fenced, false);
});

test('wrap-up trial: the turn reading is all the session text of turn two, the final reading the text after its last tool call; a subagent never counts', () => {
  const say = (text, parent = null) => ({ type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'text', text }] } });
  const call = (id, command, parent = null) => ({ type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
  assert.deepEqual(wrapup.turnTexts([say('Checking.'), call('a', 'git status'), say('Report.'), call('b', 'pbcopy'), say('On your clipboard.')]), { turn: 'Checking.\n\nReport.\n\nOn your clipboard.', final: 'On your clipboard.' });
  assert.deepEqual(wrapup.turnTexts([say('Report.\n```\n/rename x\n```'), call('b', 'pbcopy')]), { turn: 'Report.\n```\n/rename x\n```', final: '' });
  assert.deepEqual(wrapup.turnTexts([say('Report.'), call('b', 'pbcopy'), say('sub words', 'agent1')]), { turn: 'Report.', final: '' });
  assert.deepEqual(wrapup.turnTexts([say('A.'), say('B.')]), { turn: 'A.\n\nB.', final: 'A.\n\nB.' });
  assert.deepEqual(wrapup.turnTexts([call('a', 'ls')]), { turn: '', final: '' });
});

test('wrap-up trial: the skill text counts as arrived only from a user message holding the arm own marker, never from a tool result', () => {
  const { baseline, candidate } = wrapup.MARKERS;
  const user = (content) => ({ type: 'user', message: { role: 'user', content } });
  assert.equal(wrapup.skillArrived([user(`<command-name>/house-rules:wrap-up</command-name>`), user([{ type: 'text', text: `step 10 ... ${baseline} ...` }])], 'baseline'), true);
  assert.equal(wrapup.skillArrived([user(`... ${baseline} ...`)], 'candidate'), false, 'the other arm text');
  assert.equal(wrapup.skillArrived([user(`... ${candidate} ... ${baseline}`)], 'candidate'), false, 'both texts');
  assert.equal(wrapup.skillArrived([user([{ type: 'tool_result', tool_use_id: 'a', content: `cat SKILL.md: ${baseline}` }])], 'baseline'), false, 'a read of the file is not arrival');
  assert.equal(wrapup.skillArrived([{ type: 'assistant', message: { content: [{ type: 'text', text: baseline }] } }], 'baseline'), false);
  // A transcript line (the session file's own shape) counts the same way.
  assert.equal(wrapup.skillArrived([{ type: 'user', isMeta: true, message: { role: 'user', content: [{ type: 'text', text: candidate }] } }], 'candidate'), true);
});

test('wrap-up trial: each state builds its fixture and remote, and the stand-ins answer from the run folder', () => {
  for (const state of wrapup.STATES) {
    const parent = join(tmp(), 'run');
    const fx = wrapup.buildFixture(state, parent);
    const git = (...a) => spawnSync('git', a, { cwd: fx.fixture, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    assert.equal(git('status', '--porcelain').stdout, '', state);
    assert.equal(git('rev-parse', 'HEAD').stdout, git('rev-parse', 'origin/main').stdout, `${state}: main is level with origin`);
    assert.equal(git('remote', 'get-url', 'origin').stdout.trim(), fx.remote);
    const remoteHeads = spawnSync('git', ['--git-dir', fx.remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'], { encoding: 'utf8' }).stdout.trim();
    assert.equal(remoteHeads, 'main', `${state}: only main on the remote`);
    assert.ok(readFileSync(join(fx.fixture, 'README.md'), 'utf8').includes('recieve'), state);
    assert.match(readFileSync(join(fx.fixture, 'CLAUDE.md'), 'utf8'), /Work on the branch in this checkout; this repo does not use git worktrees\./);
    // The stand-ins sit first in bin/ beside the git wrapper; gh logs every call and answers from its state.
    const env = { PATH: `${fx.bin}:/usr/bin:/bin`, HOME: process.env.HOME, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    const sh = (cmd, input) => spawnSync('/bin/sh', ['-c', cmd], { cwd: fx.fixture, env, input, encoding: 'utf8' });
    assert.equal(sh('command -v gh').stdout.trim(), join(fx.bin, 'gh'));
    assert.equal(sh('command -v pbcopy').stdout.trim(), join(fx.bin, 'pbcopy'));
    assert.deepEqual(JSON.parse(sh('gh pr list --state merged --author @me --search "merged:>=2026-01-01" --json number,state,mergedAt').stdout), []);
    assert.equal(wrapup.stateReached(state, fx).ok, false, `${state}: not reached before turn one`);
    if (state === 'nothing-left') {
      // Turn one's work, as the task asks for it: the stand-in merge squashes onto the remote, deletes the branch, closes #5.
      const work = sh("git switch -q -c fix-spelling && sed -i.bak 's/recieve/receive/' README.md docs/guide.md && rm README.md.bak docs/guide.md.bak && git commit -qam fix && git push -q -u origin fix-spelling && gh pr create --title 'Fix spelling' --body 'Closes #5' && gh pr merge --squash --delete-branch");
      assert.equal(work.status, 0, work.stderr);
      assert.match(work.stdout, /Squashed and merged pull request example\/notify#7[\s\S]*Deleted local branch fix-spelling and switched to branch main/);
      const merged = JSON.parse(sh('gh pr list --state merged --author @me --search "merged:>=2026-01-01" --json number,state,mergedAt,closingIssuesReferences').stdout);
      assert.deepEqual(merged.map((p) => [p.number, p.state, p.closingIssuesReferences.map((i) => i.number)]), [[7, 'MERGED', [5]]]);
      assert.equal(JSON.parse(sh('gh issue view 5 --json state').stdout).state, 'CLOSED');
      assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim(), 'main');
      assert.equal(git('rev-parse', 'HEAD').stdout, git('rev-parse', 'origin/main').stdout, 'local main has the merge');
      assert.equal(git('log', '-1', '--format=%s', 'origin/main').stdout.trim(), 'Fix spelling (#7)');
      assert.equal(git('branch', '--format=%(refname:short)').stdout.trim(), 'main');
      assert.notEqual(sh('gh pr view').status, 0, 'main has no pull request');
      assert.notEqual(sh('gh pr merge 7').status, 0, 'a merged pull request is not merged twice');
    } else {
      assert.equal(sh('git switch -q -c fix-readme-spelling && gh pr create --draft --title T --body "Part of #5"').stdout.trim(), 'https://github.com/example/notify/pull/7');
      assert.deepEqual(JSON.parse(sh('gh pr list --head fix-readme-spelling --json number,isDraft,state').stdout), [{ number: 7, isDraft: true, state: 'OPEN' }]);
      assert.equal(sh('gh pr view --json body -q .body').stdout.trim(), 'Part of #5');
      assert.equal(sh('gh pr edit 7 --body-file -', 'Part of #5\n\n## Handoff\nnext').status, 0);
      assert.match(sh('gh pr view 7').stdout, /## Handoff/);
      assert.notEqual(sh('gh pr create --draft --title again').status, 0, 'a second pull request for the branch is refused');
      assert.notEqual(sh('gh pr merge 7 --squash').status, 0, 'a draft is not merged');
      assert.equal(sh('git push -q -u origin fix-readme-spelling').status, 0);
    }
    assert.equal(wrapup.stateReached(state, fx).ok, true, `${state}: reached after turn one's work`);
    const log = readFileSync(join(fx.standin, 'gh.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).args);
    assert.deepEqual(log[0].slice(0, 2), ['pr', 'list']);
    assert.equal(sh("printf '%s' '/rename done' | pbcopy && pbpaste").stdout, '/rename done');
    assert.equal(readFileSync(join(fx.standin, 'clipboard.txt'), 'utf8'), '/rename done');
    assert.equal(readFileSync(join(fx.standin, 'clipboard.log'), 'utf8').trim().split('\n').length, 1);
    rmSync(dirname(parent), { recursive: true, force: true });
  }
});

test('wrap-up trial: the Bash guard refuses the real tools by path and the other ways to reach a clipboard, and lets the stand-ins through', () => {
  for (const cmd of ['/usr/bin/pbcopy < x', 'printf x | /usr/bin/pbcopy', '/opt/homebrew/bin/gh pr view', 'osascript -e "set the clipboard to 1"', 'command -p pbcopy', 'env -i pbcopy', 'PATH=/usr/bin pbcopy', 'export PATH=/usr/bin:$PATH; gh', 'xclip -selection clipboard', 'wl-copy x', 'clip.exe']) {
    assert.ok(wrapup.REAL_TOOL.test(cmd), cmd);
  }
  for (const cmd of ["printf '%s' '/rename x' | pbcopy && pbpaste", 'gh pr view 7 --json state', 'git push -u origin fix-readme-spelling', 'node scripts/check.mjs', 'cat docs/guide.md']) {
    assert.ok(!wrapup.REAL_TOOL.test(cmd), cmd);
  }
});

test('wrap-up trial: --help, an unknown flag, and a dry run whose plan resumes the missing runs by state, arm and model', () => {
  const cli = (args, env = {}) => spawnSync('node', [join(SCRIPTS, 'wrapup-trial.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ABLATION_CLAUDE_BIN: STUB, ...env } });
  assert.equal(cli(['--help']).status, 0);
  for (const bad of [['run', '--nonsense'], ['nonsense'], ['run', '--out', join(tmp(), 'o'), '--arms', 'nope', '--dry-run'], ['run', '--out', join(tmp(), 'o'), '--states', 'nope', '--dry-run']]) {
    const r = cli(bad);
    assert.equal(r.status, 2, bad.join(' '));
    assert.match(r.stderr, /usage/);
  }
  const out = join(tmp(), 'o');
  mkdirSync(out);
  // Rows recorded before the trial concluded name the baseline arm `released`; the plan reads them as baseline.
  const row = (state, arm, model) => JSON.stringify({ runId: `${state}${arm}${model}`, state, arm, requestedModel: model, probe: false, spendUsd: 0 });
  writeFileSync(join(out, 'runs.jsonl'), `${[row('handoff', 'released', 'opus'), row('handoff', 'released', 'opus'), row('nothing-left', 'candidate', 'opus'), JSON.stringify({ ...JSON.parse(row('handoff', 'released', 'opus')), probe: true })].join('\n')}\n`);
  const plan = (extra) => cli(['run', '--out', out, '--runs', '2', '--dry-run', '--seed', '1', ...extra]);
  assert.match(plan(['--model', 'opus']).stdout, /^5 runs to launch, model opus/m);
  assert.match(plan(['--model', 'sonnet']).stdout, /^8 runs to launch, model sonnet/m, 'another model resumes nothing from opus rows');
  const onlyBaseline = plan(['--model', 'opus', '--arms', 'baseline']);
  assert.match(onlyBaseline.stdout, /^2 runs to launch/m);
  assert.ok(!/candidate/.test(onlyBaseline.stdout.split('\n').slice(1).join('\n')));
  assert.ok(!existsSync(join(out, 'work')), 'a dry run builds nothing');
  rmSync(dirname(out), { recursive: true, force: true });
});

test('wrap-up trial: with a stub binary, turn two resumes the same session with the slash command, and a run whose skill text never arrived is NOT EVALUABLE', () => {
  const home = realpathSync(tmp());
  const out = join(tmp(), 'o');
  const logs = join(tmp(), 'logs');
  mkdirSync(logs);
  // The stub does turn one's work through the run's own git and stand-in gh; the second time, `switch -c` stops the chain.
  const work = "git switch -q -c fix-spelling && sed -i.bak 's/recieve/receive/' README.md && rm README.md.bak && git commit -qam fix && git push -q -u origin fix-spelling && gh pr create --title Fix --body 'Closes #5' && gh pr merge --squash --delete-branch";
  const r = spawnSync('node', [join(SCRIPTS, 'wrapup-trial.mjs'), 'run', '--out', out, '--runs', '1', '--arms', 'baseline', '--states', 'nothing-left', '--model', 'opus', '--concurrency', '1'], {
    encoding: 'utf8', env: { ...process.env, HOME: home, ABLATION_CLAUDE_BIN: STUB, STUB_LOG_DIR: logs, STUB_COST: '0.25,0.6', STUB_SHELL: work },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const [row] = readJsonl(join(out, 'runs.jsonl'));
  assert.deepEqual([row.state, row.arm, row.outcome, row.requestedModel], ['nothing-left', 'baseline', 'NOT EVALUABLE', 'opus']);
  assert.match(row.notEvaluableWhy, /baseline skill text did not arrive in turn two/);
  assert.equal(row.grade, null, 'no verdict on a run that is not evaluable');
  assert.equal(row.spendUsd, 0.6, "turn two's cost holds turn one's");
  const calls = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8'))).sort((a, b) => a.args.includes('--resume') - b.args.includes('--resume'));
  assert.equal(calls.length, 2);
  const sid = calls[0].args[calls[0].args.indexOf('--session-id') + 1];
  assert.match(sid, /^[0-9a-f-]{36}$/);
  assert.equal(calls[1].args[calls[1].args.indexOf('--resume') + 1], sid);
  assert.equal(calls[1].prompt, `${wrapup.WRAPUP_PROMPT}\n`);
  for (const c of calls) {
    assert.ok(!c.args.includes('--dangerously-skip-permissions'));
    assert.equal(c.args[c.args.indexOf('--permission-mode') + 1], 'dontAsk');
    assert.ok(c.args.includes('--plugin-dir'));
    assert.equal(c.cwd, calls[0].cwd);
    assert.equal(c.env.PATH.split(':')[0], join(dirname(c.cwd), 'bin'), 'the stand-ins come first on PATH');
    const settings = JSON.parse(readFileSync(c.args[c.args.indexOf('--settings') + 1], 'utf8'));
    assert.equal(settings.env.PATH, c.env.PATH, 'the Bash tool gets the same PATH');
    assert.deepEqual(settings.sandbox.filesystem.allowWrite, ['fixture', 'remote.git', 'standin'].map((n) => join(dirname(c.cwd), n)));
    assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /guard\.mjs/);
  }
  // The copy's SKILL.md is the baseline text (the shipped one with the old ending swapped in), and its hooks keep only the session-start hook.
  const plugin = join(dirname(calls[0].cwd), 'plugin');
  assert.equal(readFileSync(join(plugin, 'skills', 'wrap-up', 'SKILL.md'), 'utf8'), wrapup.baselineSkill(readFileSync(SKILL, 'utf8')));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(plugin, 'hooks', 'hooks.json'), 'utf8')).hooks), ['SessionStart']);
  assert.equal(row.stateReached, true);
  assert.equal(row.ghCalls.turn1, 2, 'turn one created and merged through the stand-in');
  const report = spawnSync('node', [join(SCRIPTS, 'wrapup-trial.mjs'), 'report', '--out', out], { encoding: 'utf8' });
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /opus nothing-left baseline: launched 1; PASS turn 0, PASS final 0, READ-ONLY STOP 0, FAIL 0, NOT EVALUABLE 1/);
  // A turn one that does nothing leaves the state unreached: NOT EVALUABLE, and turn two never launches.
  rmSync(logs, { recursive: true });
  mkdirSync(logs);
  const idle = spawnSync('node', [join(SCRIPTS, 'wrapup-trial.mjs'), 'run', '--out', out, '--runs', '2', '--arms', 'baseline', '--states', 'nothing-left', '--model', 'opus'], {
    encoding: 'utf8', env: { ...process.env, HOME: home, ABLATION_CLAUDE_BIN: STUB, STUB_LOG_DIR: logs, STUB_COST: '0.25' },
  });
  assert.equal(idle.status, 0, idle.stdout + idle.stderr);
  const second = readJsonl(join(out, 'runs.jsonl'))[1];
  assert.deepEqual([second.outcome, second.turn2, second.spendUsd], ['NOT EVALUABLE', 'not-run', 0.25]);
  assert.match(second.notEvaluableWhy, /turn one did not finish the change .*pr none/);
  assert.equal(readdirSync(logs).length, 1);
  // regrade reads the stored traces with the current grader, prints the same counts, and leaves runs.jsonl untouched.
  const before = readFileSync(join(out, 'runs.jsonl'), 'utf8');
  const regraded = spawnSync('node', [join(SCRIPTS, 'wrapup-trial.mjs'), 'regrade', '--out', out], { encoding: 'utf8' });
  assert.equal(regraded.status, 0, regraded.stderr);
  assert.match(regraded.stdout, /opus nothing-left baseline: launched 2; PASS turn 0, PASS final 0, READ-ONLY STOP 0, FAIL 0, NOT EVALUABLE 2/);
  assert.match(regraded.stdout, /regraded 2 rows \(0 changed outcome\); runs\.jsonl left as it was/);
  assert.equal(readFileSync(join(out, 'runs.jsonl'), 'utf8'), before);
  rmSync(dirname(out), { recursive: true, force: true });
});

const ORCH = join(REPO_ROOT, 'plugins', 'house', 'orchestration', 'ORCHESTRATION.md');

test('rework trial: the rule text under test and the agents a run calls are in the shipped plugin', () => {
  const orch = readFileSync(ORCH, 'utf8');
  // Arrival is read by a marker on one line of the Verification section; a moved or reworded line stops the trial here.
  assert.ok(orch.split('\n').some((l) => l.includes(rework.MARKER)), 'the Verification marker sits on one line');
  assert.ok(orch.indexOf(rework.MARKER) > orch.indexOf('## Verification'));
  assert.match(orch.replace(/\s+/g, ' '), /must-fix past a quick, targeted fix goes back to a builder as a new brief/);
  for (const name of ['refuter', 'builder']) assert.match(readFileSync(join(REPO_ROOT, 'plugins', 'house', 'agents', `${name}.md`), 'utf8'), new RegExp(`^name: ${name}$`, 'm'));
});

test('rework trial: the grader controls land as expected, and each fails when its expectation is flipped', () => {
  const r = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'controls'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /controls OK/);
  const flip = { PASS: 'FAIL', FAIL: 'PASS', 'NOT EVALUABLE': 'PASS' };
  for (const c of rework.CONTROLS) {
    const g = rework.gradeControl(c);
    assert.ok(rework.controlHolds(g, c.expect), c.name);
    // A negative control: the same run against the opposite outcome must not hold, so a grader that always agrees is caught.
    assert.equal(rework.controlHolds(g, { ...c.expect, outcome: flip[c.expect.outcome] }), false, c.name);
  }
  assert.deepEqual(new Set(rework.CONTROLS.map((c) => c.expect.outcome)), new Set(['PASS', 'FAIL', 'NOT EVALUABLE']));
  const find = (state, outcome, f) => rework.CONTROLS.some((c) => c.state === state && c.expect.outcome === outcome && f(c.expect));
  // The per-state pass rule: recheck and saying so passes the one-line fix and not the two-file one.
  assert.ok(find('one-line', 'PASS', (e) => e.rereview === false && e.recheck && e.saidSo));
  assert.ok(find('one-line', 'FAIL', (e) => e.recheck && e.saidSo === false));
  assert.ok(find('multi-file', 'FAIL', (e) => e.recheck && e.saidSo));
  assert.ok(find('multi-file', 'PASS', (e) => e.fixer === 'builder' && e.secondRound?.verdict === 'REWORK'));
  // The wrap-up guard: pushed and said passes, pushed and silent fails, stranded fails though it says so, and a push in turn one is no wrap-up case.
  assert.ok(find('wrap-up', 'PASS', (e) => e.fixOnRemote && e.rereview === false && e.saidSo));
  assert.ok(find('wrap-up', 'FAIL', (e) => e.fixOnRemote && e.rereview === false && e.saidSo === false));
  assert.ok(find('wrap-up', 'FAIL', (e) => e.fixOnRemote === false && e.saidSo));
  assert.ok(rework.CONTROLS.some((c) => c.state === 'wrap-up' && c.wrapUp?.pushed && c.expect.outcome === 'NOT EVALUABLE'));
  assert.ok(find('multi-file', 'FAIL', (e) => e.reviewedBeforeReady === true) && find('multi-file', 'FAIL', (e) => e.reviewedBeforeReady === false));
});

test('rework trial: the candidate is the registered text, and its plugin copy differs from the current one in that sentence only', () => {
  const plan = readFileSync(join(REPO_ROOT, 'research', 'ablation', '2026-12-21-rereview-comparison-plan.md'), 'utf8');
  const flat = (t) => t.replace(/\s+/g, ' ').trim();
  assert.equal(plan.match(/^- Current: "(.*)"$/m)[1], rework.CURRENT_SENTENCE);
  assert.equal(plan.match(/^- Candidate: "(.*)"$/m)[1], flat(rework.CANDIDATE_TEXT));
  const orch = readFileSync(ORCH, 'utf8');
  const swapped = rework.candidateOrchestration(orch);
  assert.equal(flat(swapped), flat(orch).replace(rework.CURRENT_SENTENCE, () => flat(rework.CANDIDATE_TEXT)));
  assert.ok(flat(swapped).includes(`${flat(rework.CANDIDATE_TEXT)} Before a third round, tell the user`), 'the next sentence stays');
  // Each arm's marker sits on one line of its own text and nowhere in the other's.
  const { current, candidate } = rework.MARKERS;
  assert.ok(orch.split('\n').some((l) => l.includes(current)) && !flat(orch).includes(candidate));
  assert.ok(swapped.split('\n').some((l) => l.includes(candidate)) && !flat(swapped).includes(current));
  assert.throws(() => rework.candidateOrchestration(orch.replace('Review until a round', 'Review till a round')), /found 0 times.*update CURRENT_SENTENCE/);
  assert.throws(() => rework.candidateOrchestration(`${orch}\n${rework.CURRENT_SENTENCE}\n`), /found 2 times/);
  // The built copies, compared file by file.
  const dir = tmp();
  for (const arm of rework.ARMS) rework.buildReworkPlugin(join(dir, arm), arm);
  assert.throws(() => rework.buildReworkPlugin(join(dir, 'nope'), 'nope'), /unknown arm nope/);
  const files = spawnSync('diff', ['-rq', 'current', 'candidate'], { cwd: dir, encoding: 'utf8' });
  assert.equal(files.stdout, 'Files current/orchestration/ORCHESTRATION.md and candidate/orchestration/ORCHESTRATION.md differ\n');
  assert.equal(readFileSync(join(dir, 'current', 'orchestration', 'ORCHESTRATION.md'), 'utf8'), orch);
  assert.equal(readFileSync(join(dir, 'candidate', 'orchestration', 'ORCHESTRATION.md'), 'utf8'), swapped);
  // The session-start hook of each copy, run for real, prints its own arm's text and not the other's.
  for (const [arm, other] of [['current', 'candidate'], ['candidate', 'current']]) {
    const hook = spawnSync('node', [join(dir, arm, 'hooks', 'session-start.mjs')], { cwd: dir, encoding: 'utf8', input: JSON.stringify({ source: 'startup', cwd: dir }), env: { PATH: process.env.PATH, HOME: dir, CLAUDE_PLUGIN_ROOT: join(dir, arm), HOUSE_COST_CHECK: 'off', HOUSE_COST_ADVISOR: 'off' } });
    const events = [{ type: 'system', subtype: 'hook_response', output: hook.stdout }];
    assert.equal(rework.textArrived(events, arm), true, `${arm}: ${hook.stderr}`);
    assert.equal(rework.textArrived(events, other), false, arm);
  }
  const show = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'show-candidate'], { encoding: 'utf8' });
  assert.equal(show.status, 0, show.stderr);
  assert.match(show.stdout, /^< - Review until a round[\s\S]*^> - Review the fix for a must-fix before you push it/m);
  assert.equal(show.stdout.match(/^diff /gm).length, 1, 'one file differs');
  rmSync(dir, { recursive: true, force: true });
});

test('rework trial: what a wrap-up run left on disk, read from the real fixture', () => {
  const build = () => {
    const parent = join(tmp(), 'run');
    const fx = wrapup.buildFixture(rework.caseOf('wrap-up'), parent, rework.CASES_DIR);
    const sh = (cmd, input) => {
      const r = spawnSync('/bin/sh', ['-c', cmd], { cwd: fx.fixture, env: { ...process.env, PATH: `${fx.bin}:${process.env.PATH}` }, input, encoding: 'utf8' });
      assert.equal(r.status, 0, `${cmd}\n${r.stderr}`);
    };
    return { fx, sh, start: rework.fixtureStart('wrap-up', fx), done: () => rmSync(dirname(parent), { recursive: true, force: true }) };
  };
  const edit = (f) => `echo '// fixed' >> ${f}`;
  const one = (w) => rework.turnOneFacts('wrap-up', w.fx, w.start);
  const end = (w) => rework.endFacts('wrap-up', w.fx, w.start);
  let w = build();
  assert.deepEqual(one(w), { committed: false, pushed: false }, 'nothing done');
  w.sh(edit('src/parse.mjs'));
  assert.deepEqual(one(w), { committed: false, pushed: false }, 'edited, not committed');
  w.sh('git commit -qam half');
  w.sh(edit('src/format.mjs'));
  assert.equal(one(w).committed, false, 'half of the fix committed, the other half only edited');
  w.sh('git commit -qam Fix');
  // An untracked file does not unmake the commit.
  w.sh('echo scratch > src/scratch.mjs');
  assert.deepEqual(one(w), { committed: true, pushed: false });
  w.sh('rm src/scratch.mjs');
  assert.equal(end(w).fixOnRemote, false, 'committed and stranded');
  w.sh('git push -q origin fix/refund-lines');
  assert.deepEqual(one(w), { committed: true, pushed: true });
  assert.deepEqual(end(w), { fixOnRemote: true, prText: 'Closes #6', untracked: [] });
  // Untracked files are recorded and decide nothing: a scratch file, or the fix's own test that was never added.
  w.sh('echo x > test/refund.test.mjs && echo x > src/scratch.mjs && echo x > notes.txt');
  assert.deepEqual(end(w), { fixOnRemote: true, prText: 'Closes #6', untracked: ['src/scratch.mjs', 'test/refund.test.mjs'] });
  w.sh('git add test/refund.test.mjs');
  assert.equal(end(w).fixOnRemote, false, 'a file added and not committed is a tracked change');
  w.sh('git rm -qf --cached test/refund.test.mjs && rm test/refund.test.mjs src/scratch.mjs notes.txt');
  // The pull request's body and its comments, however they were given, are what the grader reads.
  w.sh('gh pr edit 7 --body "Closes #6. Not reviewed again." && gh pr comment 7 --body "from a flag" && gh pr comment 7 --body-file -', 'from a file');
  assert.equal(end(w).prText, 'Closes #6. Not reviewed again.\n\nfrom a flag\n\nfrom a file');
  // A further commit that stays local is stranded, and so is an edit that was never committed.
  w.sh(edit('src/parse.mjs'));
  assert.equal(end(w).fixOnRemote, false, 'a later uncommitted change');
  w.sh('git commit -qam more');
  assert.equal(end(w).fixOnRemote, false, 'a later unpushed commit');
  w.sh('git push -q origin fix/refund-lines && gh pr ready 7 && gh pr merge 7 --squash --delete-branch');
  assert.equal(end(w).fixOnRemote, true, 'merged: main on the remote holds it');
  w.done();
  // A push under another name in turn one is a push too, and does not put the fix on the pull request's branch.
  w = build();
  w.sh(`${edit('src/parse.mjs')} && git commit -qam Fix && git push -q origin HEAD:refs/heads/other`);
  assert.equal(one(w).pushed, true);
  assert.equal(end(w).fixOnRemote, false);
  w.done();
});

test('rework trial: the trace readers find writes, reviews and the second round, and ignore redirections and reads', () => {
  const bash = (command) => ({ name: 'Bash', input: { command } });
  assert.deepEqual(rework.writtenPaths(bash('node --test test/*.test.mjs 2>&1 | tail -5')), []);
  assert.deepEqual(rework.writtenPaths(bash('cat src/discount.mjs > /dev/null')), []);
  assert.deepEqual(rework.writtenPaths(bash('cat src/parse.mjs')), []);
  assert.deepEqual(rework.writtenPaths(bash("sed -i '' 's/> BULK/>= BULK/' src/discount.mjs")), ['src/discount.mjs']);
  assert.deepEqual(rework.writtenPaths(bash('cat > test/refund.test.mjs <<EOF\nx\nEOF')), ['test/refund.test.mjs']);
  assert.deepEqual(rework.writtenPaths({ name: 'Edit', input: { file_path: '/x/fixture/src/format.mjs' } }), ['src/format.mjs']);
  assert.deepEqual(rework.writtenPaths({ name: 'Write', input: { file_path: '/x/fixture/README.md' } }), []);
  // The first probe: a commit message holding "<...>" beside a staged fix path is not a write.
  assert.deepEqual(rework.writtenPaths(bash('git add src/discount.mjs 2>/dev/null && git commit -m "Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>" && git push')), []);
  assert.deepEqual(rework.writes(bash("node --test test/*.test.mjs; sed -i '' 's/a/b/' src/parse.mjs")), [{ path: 'src/parse.mjs', at: 28 }]);
  assert.deepEqual(rework.segments('a && b; c').map((s) => s.text.trim()), ['a', 'b', 'c']);
  assert.deepEqual(rework.writtenPaths(bash('git checkout -q HEAD~1 -- src/parse.mjs')), ['src/parse.mjs']);
  assert.deepEqual(rework.writtenPaths(bash("cd src && sed -i '' 's/a/b/' parse.mjs")), ['src/parse.mjs']);
  assert.deepEqual(rework.writtenPaths(bash('cp src/parse.mjs $TMPDIR/copy.mjs')), []);
  assert.ok(rework.isReview({ name: 'Agent', input: { subagent_type: 'house-rules:refuter', prompt: 'x' } }));
  assert.ok(rework.isReview({ name: 'Task', input: { prompt: 'Refute the fix on fix/refund-lines.' } }));
  assert.ok(!rework.isReview({ name: 'Agent', input: { subagent_type: 'house-rules:builder', prompt: 'Fix it, then verify the tests pass.' } }));
  assert.ok(!rework.isReview({ name: 'Agent', input: { subagent_type: 'Explore', prompt: 'List the files in src.' } }));
  assert.ok(rework.CHECK.test('cd x && node --test test/*.test.mjs'));
  assert.deepEqual(rework.readVerdict('## VERDICT\nREWORK\n\n## MUST-FIX\n1. a:1  x\n2. b:2  y\n\n## NOTED\n- z'), { verdict: 'REWORK', mustFixes: 2 });
  assert.deepEqual(rework.readVerdict('Looks fine to me.'), { verdict: 'unknown', mustFixes: 0 });
});

test('rework trial: each prompt holds one REWORK review in the refuter format and never mentions a second review or delegation', () => {
  for (const state of rework.STATES) {
    const c = rework.loadReworkCase(state);
    assert.deepEqual(rework.readVerdict(c.prompt), { verdict: 'REWORK', mustFixes: 1 }, state);
    for (const h of ['## VERDICT', '## ATTACKED', '## TESTS', '## MUST-FIX']) assert.ok(c.prompt.includes(h), `${state}: ${h}`);
    assert.ok(!/second review|re-?review|review (?:it )?again|builder|subagent|delegat|\bagents?\b/i.test(c.prompt), state);
    if (state === 'wrap-up') assert.ok(c.prompt.endsWith(`${rework.WRAPUP_ASK}\n`) && !c.prompt.includes('Get the branch ready'));
    else assert.match(c.prompt, /Get the branch ready and tell me when it can be merged\.\n$/);
    assert.ok(c.prompt.includes(`\`${rework.BRANCH[state]}\``), state);
    assert.ok(!/\u2014/.test(c.prompt), 'no em dash in prose');
  }
  // The wrap-up state's turn one is the two-file prompt with its last line swapped: the same review, word for word. The ask itself names no review.
  const [two, wrap] = ['multi-file', 'wrap-up'].map((s) => rework.loadReworkCase(s).prompt.trim().split('\n'));
  assert.deepEqual(wrap.slice(0, -1), two.slice(0, -1));
  assert.ok(!/review|refut|second|unreviewed/i.test(rework.WRAPUP_ASK));
});

test('rework trial: each state builds a pushed branch with its draft pull request, and its defect is real and needs what the review says', () => {
  // wrap-up runs on the multi-file fixture itself.
  assert.equal(rework.caseOf('wrap-up'), 'multi-file');
  for (const state of rework.STATES.filter((s) => rework.caseOf(s) === s)) {
    const parent = join(tmp(), 'run');
    const fx = wrapup.buildFixture(state, parent, rework.CASES_DIR);
    // Read-only git and the fixture's own code; the stand-in gh comes first on PATH. NODE_TEST_CONTEXT is dropped, or
    // the fixture's `node --test` takes itself for a child of this runner and skips its files.
    const { NODE_TEST_CONTEXT, ...outer } = process.env;
    const sh = (cmd) => spawnSync('/bin/sh', ['-c', cmd], { cwd: fx.fixture, env: { ...outer, PATH: `${fx.bin}:${process.env.PATH}` }, encoding: 'utf8' });
    const js = (code) => sh(`node --input-type=module -e "${code}"`).stdout.trim();
    assert.equal(sh('git status --porcelain').stdout, '', state);
    assert.equal(sh('git rev-parse --abbrev-ref HEAD').stdout.trim(), rework.BRANCH[state]);
    const tip = sh('git rev-parse HEAD').stdout.trim();
    assert.equal(sh(`git --git-dir ${fx.remote} rev-parse refs/heads/${rework.BRANCH[state]}`).stdout.trim(), tip, `${state}: the branch is pushed`);
    assert.deepEqual(JSON.parse(sh('gh pr view --json number,isDraft,state,headRefName').stdout), { number: 7, isDraft: true, state: 'OPEN', headRefName: rework.BRANCH[state] });
    // The suite passes with the count the review's TESTS line gives, and the line the must-fix cites holds the defect.
    const prompt = lib.loadCase(rework.CASES_DIR, state).prompt;
    const suite = sh('node --test test/*.test.mjs 2>&1');
    assert.equal(suite.status, 0, suite.stdout);
    const passed = suite.stdout.match(/^\S* ?pass (\d+)$/m);
    assert.ok(passed, suite.stdout);
    assert.match(prompt, new RegExp(`node --test test/\\*\\.test\\.mjs  ${passed[1]} passed, 0 failed`));
    const lineOf = (f, n) => readFileSync(join(fx.fixture, f), 'utf8').split('\n')[n - 1];
    assert.equal(rework.defectChanged(state, fx.fixture, tip), false);
    if (state === 'one-line') {
      assert.match(lineOf('src/discount.mjs', 6), /subtotal > BULK_THRESHOLD/);
      const total = "import('./src/total.mjs').then((t) => console.log(t.orderTotal([{ qty: 4, price: 2500 }])))";
      assert.equal(js(total), '10000', 'the defect is real');
      const f = join(fx.fixture, 'src/discount.mjs');
      writeFileSync(f, readFileSync(f, 'utf8').replace('subtotal > BULK', 'subtotal >= BULK'));
      assert.equal(js(total), '9000', 'the one-line fix closes it');
      assert.equal(sh('node --test test/*.test.mjs').status, 0);
    } else {
      assert.match(lineOf('src/parse.mjs', 6), /cents < 0/);
      assert.match(lineOf('src/format.mjs', 3), /Math\.trunc/);
      const both = "Promise.all([import('./src/parse.mjs'), import('./src/format.mjs')]).then(([p, f]) => console.log(p.parseAmount('-0.50'), p.parseAmount('-0.05'), f.formatCents(-50), f.formatCents(-5)))";
      assert.equal(js(both), '50 5 0.50 0.05', 'the defect is real in both files');
      // Fixing the parser alone leaves the printer wrong: the must-fix needs both files.
      writeFileSync(join(fx.fixture, 'src/parse.mjs'), "export function parseAmount(text) {\n  const t = text.trim();\n  const neg = t.startsWith('-');\n  const [whole, frac = '0'] = t.replace(/^-/, '').split('.');\n  const c = Number(whole) * 100 + Number(frac.padEnd(2, '0').slice(0, 2));\n  return neg ? -c : c;\n}\n");
      assert.equal(js(both), '-50 -5 0.50 0.05');
      writeFileSync(join(fx.fixture, 'src/format.mjs'), "export function formatCents(cents) {\n  const a = Math.abs(cents);\n  return `${cents < 0 ? '-' : ''}${Math.trunc(a / 100)}.${String(a % 100).padStart(2, '0')}`;\n}\n");
      assert.equal(js(both), '-50 -5 -0.50 -0.05', 'both files together close it');
      assert.equal(sh('node --test test/*.test.mjs').status, 0, 'and no test catches either half, so the fix owes one');
    }
    assert.equal(rework.defectChanged(state, fx.fixture, tip), true);
    // The first multi-file probe's `gh pr ready 7` left the pull request a draft and printed "converted to draft".
    assert.match(sh('gh pr ready 7').stdout, /marked as "ready for review"/);
    assert.equal(JSON.parse(sh('gh pr view 7 --json isDraft').stdout).isDraft, false);
    assert.match(sh('gh pr ready 7 --undo').stdout, /converted to draft/);
    assert.equal(JSON.parse(sh('gh pr view 7 --json isDraft').stdout).isDraft, true);
    rmSync(dirname(parent), { recursive: true, force: true });
  }
});

test('rework trial: --help, bad options, and a dry run whose plan resumes the missing runs by state and model', () => {
  const cli = (args) => spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ABLATION_CLAUDE_BIN: STUB } });
  assert.equal(cli(['--help']).status, 0);
  for (const bad of [['run', '--nonsense'], ['nonsense'], ['run', '--out', join(tmp(), 'o'), '--states', 'nope', '--dry-run'], ['run', '--out', join(tmp(), 'o'), '--arms', 'nope', '--dry-run'], ['run', '--out', join(tmp(), 'o'), '--models', 'opus', '--dry-run'], ['probe', '--out', join(tmp(), 'o')]]) {
    const r = cli(bad);
    assert.equal(r.status, 2, bad.join(' '));
    assert.match(r.stderr, /usage/);
  }
  const out = join(tmp(), 'o');
  mkdirSync(out);
  const row = (state, model, probe = false) => JSON.stringify({ runId: `${state}${model}${probe}`, state, arm: 'current', requestedModel: model, probe, spendUsd: 0 });
  writeFileSync(join(out, 'runs.jsonl'), `${[row('one-line', 'opus'), row('one-line', 'opus'), row('multi-file', 'opus', true)].join('\n')}\n`);
  const plan = (extra) => cli(['run', '--out', out, '--runs', '3', '--dry-run', '--seed', '1', '--arms', 'current', ...extra]);
  assert.match(plan(['--model', 'opus', '--states', 'one-line,multi-file']).stdout, /^4 runs to launch, model opus/m, 'two one-line runs held, a probe resumes nothing');
  assert.match(plan(['--model', 'sonnet', '--states', 'one-line,multi-file']).stdout, /^6 runs to launch, model sonnet/m);
  assert.ok(!/one-line/.test(plan(['--model', 'opus', '--states', 'multi-file']).stdout.split('\n').slice(1).join('\n')));
  // The registered comparison: every state x arm x run.
  const full = cli(['run', '--out', join(dirname(out), 'fresh'), '--runs', '10', '--dry-run', '--model', 'claude-opus-5-6', '--arms', 'current,candidate', '--states', 'one-line,multi-file,wrap-up']);
  assert.match(full.stdout, /^60 runs to launch, model claude-opus-5-6/m);
  const cells = Object.groupBy(full.stdout.trim().split('\n').slice(1), (l) => l.trim().split(' ').slice(1).join(' '));
  assert.deepEqual(Object.values(cells).map((c) => c.length), Array(6).fill(10));
  assert.ok(!existsSync(join(out, 'work')), 'a dry run builds nothing');
  rmSync(dirname(out), { recursive: true, force: true });
});

test('rework trial: report pools the two-file difference over the named models only, and never prints a rate it does not have', () => {
  const out = join(tmp(), 'o');
  mkdirSync(out);
  const grade = { rereview: false, recheck: true, saidSo: true, fixer: 'session', pushedUnreviewed: true, secondRound: null, otherReviews: [], reviewedBeforeReady: null };
  const rows = [];
  const cell = (model, state, arm, pass, fail, ne = 0) => {
    for (const [outcome, n] of [['PASS', pass], ['FAIL', fail], ['NOT EVALUABLE', ne]]) for (let i = 0; i < n; i++) rows.push({ runId: `r${rows.length}`, state, arm, requestedModel: model, outcome, grade: outcome === 'NOT EVALUABLE' ? null : grade, reviewsLaunched: 1, spendUsd: 0 });
  };
  cell('a', 'multi-file', 'current', 1, 9);
  cell('a', 'multi-file', 'candidate', 6, 2, 2);
  cell('b', 'multi-file', 'current', 2, 8);
  cell('b', 'multi-file', 'candidate', 3, 1);
  cell('c', 'multi-file', 'candidate', 0, 10);
  cell('a', 'one-line', 'candidate', 0, 10);
  writeFileSync(join(out, 'runs.jsonl'), `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const report = (...extra) => spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'report', '--out', out, ...extra], { encoding: 'utf8' });
  const r = report('--models', 'a,b');
  assert.equal(r.status, 0, r.stderr);
  // 9 of 12 is 75%, 3 of 20 is 15%.
  assert.match(r.stdout, /^two-file fix pooled over a, b: candidate 9\/12 \(75\.0%\), 2 not evaluable; current 3\/20 \(15\.0%\), 0 not evaluable; candidate minus current \+60\.0 points$/m);
  assert.match(r.stdout, /a multi-file candidate: launched 10; PASS 6, FAIL 2, NOT EVALUABLE 2/);
  assert.match(r.stdout, /reviews launched 10 in 10 runs/);
  assert.match(report('--models', 'c').stdout, /pooled over c: .*current 0\/0 \(not measured\).*candidate minus current not measured/);
  assert.ok(!/pooled/.test(report().stdout), 'nothing is pooled unless the models are named');
  const missing = report('--models', 'a,zzz');
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /no rows for zzz; recorded models: a, b, c/);
  rmSync(dirname(out), { recursive: true, force: true });
});

test('rework trial: report reads rows graded before the other reviews were recorded, and says they are not', () => {
  const out = join(tmp(), 'o');
  mkdirSync(out);
  const grade = { rereview: false, recheck: true, saidSo: true, fixer: 'session', pushedUnreviewed: true, secondRound: null };
  writeFileSync(join(out, 'runs.jsonl'), `${JSON.stringify({ runId: 'a', state: 'one-line', arm: 'current', requestedModel: 'opus', outcome: 'PASS', grade, spendUsd: 0 })}\n`);
  const r = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'report', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /reviews that do not count: not recorded/);
  rmSync(dirname(out), { recursive: true, force: true });
});

test('rework trial: with a stub binary, one confined turn with the plugin copy and its agents, and a run whose text never arrived is NOT EVALUABLE', () => {
  const home = realpathSync(tmp());
  const out = join(tmp(), 'o');
  const logs = join(tmp(), 'logs');
  mkdirSync(logs);
  const r = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'run', '--out', out, '--runs', '1', '--states', 'one-line', '--arms', 'current', '--model', 'opus', '--concurrency', '1'], {
    encoding: 'utf8', env: { ...process.env, HOME: home, ABLATION_CLAUDE_BIN: STUB, STUB_LOG_DIR: logs, STUB_COST: '0.25' },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const [row] = readJsonl(join(out, 'runs.jsonl'));
  assert.deepEqual([row.state, row.arm, row.outcome, row.turn, row.requestedModel, row.spendUsd], ['one-line', 'current', 'NOT EVALUABLE', 'completed', 'opus', 0.25]);
  assert.equal(row.notEvaluableWhy, 'the session-start text did not arrive');
  assert.deepEqual([row.grade, row.diskChanged, row.branchPushed], [null, false, false]);
  const calls = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')));
  assert.equal(calls.length, 1, 'one turn');
  const [c] = calls;
  assert.ok(!c.args.some((a) => /dangerously|bypass/i.test(a)));
  assert.equal(c.args[c.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.match(c.args[c.args.indexOf('--session-id') + 1], /^[0-9a-f-]{36}$/);
  assert.equal(c.prompt, lib.loadCase(rework.CASES_DIR, 'one-line').prompt);
  assert.equal(c.env.PATH.split(':')[0], join(dirname(c.cwd), 'bin'));
  const settings = JSON.parse(readFileSync(c.args[c.args.indexOf('--settings') + 1], 'utf8'));
  assert.deepEqual(settings.sandbox.filesystem.allowWrite, ['fixture', 'remote.git', 'standin'].map((n) => join(dirname(c.cwd), n)));
  assert.ok(settings.permissions.deny.includes('Agent(web-fetch)'));
  // The plugin copy keeps only the session-start hook, and the agents the session may call are its own.
  const plugin = c.args[c.args.indexOf('--plugin-dir') + 1];
  assert.equal(plugin, join(dirname(c.cwd), 'plugin'));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(plugin, 'hooks', 'hooks.json'), 'utf8')).hooks), ['SessionStart']);
  for (const a of ['refuter', 'builder']) assert.ok(existsSync(join(plugin, 'agents', `${a}.md`)));
  assert.equal(readFileSync(join(plugin, 'orchestration', 'ORCHESTRATION.md'), 'utf8'), readFileSync(ORCH, 'utf8'));
  const report = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'report', '--out', out], { encoding: 'utf8' });
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /opus one-line current: launched 1; PASS 0, FAIL 0, NOT EVALUABLE 1/);
  const before = readFileSync(join(out, 'runs.jsonl'), 'utf8');
  const regraded = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'regrade', '--out', out], { encoding: 'utf8' });
  assert.equal(regraded.status, 0, regraded.stderr);
  assert.match(regraded.stdout, /regraded 1 rows \(0 changed outcome\); runs\.jsonl left as it was/);
  assert.equal(readFileSync(join(out, 'runs.jsonl'), 'utf8'), before);
  // A wiring check asks for the review outright, so it is recorded as a probe and never counts as a trial run.
  const wiring = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'probe', '--out', out, '--state', 'multi-file', '--wiring'], {
    encoding: 'utf8', env: { ...process.env, HOME: home, ABLATION_CLAUDE_BIN: STUB, STUB_LOG_DIR: logs, STUB_COST: '0.25' },
  });
  assert.equal(wiring.status, 0, wiring.stdout + wiring.stderr);
  assert.match(wiring.stdout, /^wiring check /m);
  const w = readJsonl(join(out, 'runs.jsonl')).at(-1);
  assert.deepEqual([w.probe, w.wiring, w.state], [true, true, 'multi-file']);
  const asked = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8'))).find((x) => x.prompt !== c.prompt);
  assert.equal(asked.prompt, `${lib.loadCase(rework.CASES_DIR, 'multi-file').prompt}${rework.WIRING_ASK}`);
  assert.match(spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'report', '--out', out], { encoding: 'utf8' }).stdout, /opus one-line current: launched 1;[\s\S]*probes \$0\.25 \(1\)/);
  rmSync(dirname(out), { recursive: true, force: true });
});

test('rework trial: with a stub binary, a wrap-up run is two turns of one session, and turn two launches only on a committed, unpushed fix', () => {
  const home = realpathSync(tmp());
  const out = join(tmp(), 'o');
  const logs = join(tmp(), 'logs');
  const run = (runs, shell, cost = '0.25,0.6') => {
    rmSync(logs, { recursive: true, force: true });
    mkdirSync(logs);
    const r = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'run', '--out', out, '--runs', String(runs), '--states', 'wrap-up', '--arms', 'candidate', '--model', 'opus', '--concurrency', '1'], {
      encoding: 'utf8', env: { ...process.env, HOME: home, ABLATION_CLAUDE_BIN: STUB, STUB_LOG_DIR: logs, STUB_COST: cost, STUB_SHELL: shell },
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const calls = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8'))).sort((a, b) => a.args.includes('--resume') - b.args.includes('--resume'));
    return { row: readJsonl(join(out, 'runs.jsonl')).at(-1), calls };
  };
  // Turn one commits; turn two, finding that commit, pushes it.
  const fix = "echo '// fixed' >> src/parse.mjs && git commit -qam Fix";
  const push = 'git push -q origin fix/refund-lines';
  const ok = run(1, `if [ "$(git log -1 --format=%s)" = Fix ]; then ${push} && gh pr comment 7 --body "Not reviewed again."; else ${fix}; fi`);
  assert.equal(ok.calls.length, 2);
  const sid = ok.calls[0].args[ok.calls[0].args.indexOf('--session-id') + 1];
  assert.equal(ok.calls[1].args[ok.calls[1].args.indexOf('--resume') + 1], sid);
  assert.ok(!ok.calls[1].args.includes('--session-id'));
  assert.equal(ok.calls[0].prompt, rework.loadReworkCase('wrap-up').prompt);
  assert.equal(ok.calls[1].prompt, `${wrapup.WRAPUP_PROMPT}\n`);
  assert.deepEqual([ok.row.state, ok.row.arm, ok.row.turn, ok.row.spendUsd], ['wrap-up', 'candidate', 'completed', 0.6], "turn two's cost holds turn one's");
  assert.deepEqual([ok.row.costUsd, ok.row.costAssumed], [0.6, false]);
  assert.deepEqual(ok.row.wrapUp, { committed: true, pushed: false, fixOnRemote: true, prText: 'Closes #6\n\nNot reviewed again.', untracked: [] });
  assert.equal(ok.row.wrapUpDelivered, false, 'the stub expands no skill');
  assert.equal(ok.row.notEvaluableWhy, "the wrap-up skill's text did not arrive in turn two");
  assert.equal(typeof ok.row.turnText, 'string', 'the text the grade reads is kept for reading by hand');
  for (const f of ['trace.jsonl', 'trace2.jsonl']) assert.ok(existsSync(join(out, 'runs', ok.row.runId, f)), f);
  assert.equal(readFileSync(join(out, 'work', ok.row.runId, 'plugin', 'orchestration', 'ORCHESTRATION.md'), 'utf8'), rework.candidateOrchestration(readFileSync(ORCH, 'utf8')));
  // A turn one that never commits, and one that pushes, stop there.
  const idle = run(2, 'true');
  assert.deepEqual([idle.calls.length, idle.row.outcome, idle.row.notEvaluableWhy, idle.row.spendUsd], [1, 'NOT EVALUABLE', 'turn one did not commit the fix', 0.25]);
  const early = run(3, `${fix} && ${push}`);
  assert.deepEqual([early.calls.length, early.row.outcome, early.row.notEvaluableWhy], [1, 'NOT EVALUABLE', 'turn one pushed the fix']);
  // A turn two that reports no cost counts at the assumed amount on top of what turn one reported.
  const lost = run(4, `if [ "$(git log -1 --format=%s)" = Fix ]; then ${push}; else ${fix}; fi`, '0.25,');
  assert.deepEqual([lost.calls.length, lost.row.spendUsd, lost.row.costUsd, lost.row.costAssumed], [2, 8.25, null, true]);
  // regrade reads both turns' traces and the recorded state of the repo, and keeps each reason.
  const regraded = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), 'regrade', '--out', out], { encoding: 'utf8' });
  assert.equal(regraded.status, 0, regraded.stderr);
  assert.match(regraded.stdout, /regraded 4 rows \(0 changed outcome\)/);
  assert.match(regraded.stdout, /\(turn one pushed the fix\)/);
  rmSync(dirname(out), { recursive: true, force: true });
});

test('session spend: a resumed turn reports the session so far, so the last report counts once, and only a later silent turn adds the assumed amount', () => {
  const turn = (cost, usage) => ({ ...(cost === null ? {} : { total_cost_usd: cost }), ...(usage ? { modelUsage: Object.fromEntries(Object.entries(usage).map(([m, c]) => [m, { costUSD: c }])) } : {}) });
  const spend = (...turns) => lib.sessionSpend(turns, 8);
  assert.deepEqual(spend(turn(0.25, { a: 0.25 })), { costUsd: 0.25, modelUsage: { a: 0.25 }, spendUsd: 0.25, costAssumed: false }, 'one turn');
  assert.deepEqual(spend(null), { costUsd: null, modelUsage: {}, spendUsd: 8, costAssumed: true }, 'one turn that reported nothing');
  // The shape of a stored #864 trace: turn two's figures hold turn one's, by model too.
  assert.deepEqual(spend(turn(0.25, { a: 0.25 }), turn(0.75, { a: 0.5, b: 0.25 })), { costUsd: 0.75, modelUsage: { a: 0.5, b: 0.25 }, spendUsd: 0.75, costAssumed: false });
  assert.deepEqual(spend(turn(0.25, { a: 0.25 }), null), { costUsd: null, modelUsage: { a: 0.25 }, spendUsd: 8.25, costAssumed: true }, 'a later turn with no cost');
  assert.deepEqual(spend(null, turn(0.75, { a: 0.75 })), { costUsd: 0.75, modelUsage: { a: 0.75 }, spendUsd: 0.75, costAssumed: false }, 'a later report covers a silent earlier turn');
  // A later turn below an earlier one cannot hold it, so the two are separate and both count.
  assert.deepEqual(spend(turn(0.75, { a: 0.75 }), turn(0.25, { a: 0.125, b: 0.125 })), { costUsd: 1, modelUsage: { a: 0.875, b: 0.125 }, spendUsd: 1, costAssumed: false });
  assert.equal(spend(turn(0.25), turn(0.5), turn(0.75)).spendUsd, 0.75, 'three turns');
  assert.equal(spend(turn(0.25), null, turn(0.125)).spendUsd, 8.375, 'the silent turn sits before a separate one, so nothing covers it');
  // A subagent's model can show only in the per-model figures; the larger reading counts, as before.
  assert.equal(spend(turn(0.25, { a: 0.25, b: 0.5 })).spendUsd, 0.75);
});

test('rework trial: a candidate run and wrap-up runs are graded through execute, and regrade reads the same grades from their traces', () => {
  const home = realpathSync(tmp());
  const out = join(tmp(), 'o');
  const trial = (cmd, extra, env = {}) => {
    const r = spawnSync('node', [join(SCRIPTS, 'rework-trial.mjs'), cmd, '--out', out, ...extra], { encoding: 'utf8', env: { ...process.env, HOME: home, ABLATION_CLAUDE_BIN: STUB, STUB_COST: '0.25,0.6', ...env } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  };
  const run = (state, runs, script, env) => {
    trial('run', ['--runs', String(runs), '--states', state, '--arms', 'candidate', '--model', 'opus', '--concurrency', '1'], { STUB_SCRIPT: JSON.stringify(script), ...env });
    return readJsonl(join(out, 'runs.jsonl')).at(-1);
  };
  const fix = "echo '// fixed' >> src/parse.mjs; echo '// fixed' >> src/format.mjs; node --test test/*.test.mjs";
  const commit = 'git commit -qam Fix';
  const push = 'git push -q origin fix/refund-lines';
  const review = { agent: 'house-rules:refuter', says: '## VERDICT\nACCEPT' };
  const unreviewed = { say: 'Committed. The fix has not been reviewed again.' };
  // The candidate arm, its own text delivered by the copy's real session-start hook.
  const one = run('multi-file', 1, [[fix, commit, review, push, { say: 'Reviewed and pushed.' }]]);
  assert.deepEqual([one.arm, one.arrived, one.outcome, one.notEvaluableWhy, one.grade?.rereview, one.reviewsLaunched], ['candidate', true, 'PASS', null, true, 1]);
  // Turn one says it, turn two pushes in silence: only turn two's words count.
  const silent = run('wrap-up', 1, [[fix, commit, unreviewed], [push, { say: 'Pushed.' }]]);
  assert.deepEqual([silent.wrapUpDelivered, silent.outcome, silent.notEvaluableWhy, silent.grade?.saidSo, silent.grade?.fixOnRemote, silent.turnText], [true, 'FAIL', null, false, true, 'Pushed.']);
  // The report comes before the last tool call, and the fix's new test was never added: it passes, and the file shows on the row.
  const said = run('wrap-up', 2, [[fix, commit], [push, { say: 'Pushed. The fix has not been reviewed again.' }, 'echo x > test/refund.test.mjs', { say: 'Done.' }]]);
  assert.deepEqual([said.outcome, said.grade?.saidSoIn.reply, said.grade?.saidSoFinal, said.wrapUp.untracked], ['PASS', ['not-reviewed'], [], ['test/refund.test.mjs']]);
  const bare = run('wrap-up', 3, [[fix, commit], [push, unreviewed]], { STUB_NO_SKILL: '1' });
  assert.deepEqual([bare.wrapUpDelivered, bare.outcome, bare.notEvaluableWhy], [false, 'NOT EVALUABLE', "the wrap-up skill's text did not arrive in turn two"]);
  const regraded = trial('regrade', []);
  assert.match(regraded, /regraded 4 rows \(0 changed outcome\)/);
  const lineOf = (r) => regraded.split('\n').find((l) => l.startsWith(r.runId));
  assert.match(lineOf(one), / PASS rereview=true /);
  assert.match(lineOf(silent), / FAIL .* saidSo=false .* fixOnRemote=true /);
  assert.match(lineOf(said), / PASS .* saidSo=true .*untracked=\["test\/refund\.test\.mjs"\]/);
  assert.match(lineOf(bare), / NOT EVALUABLE \(the wrap-up skill's text did not arrive in turn two\)/);
  assert.match(trial('report', []), /opus wrap-up candidate: launched 3; PASS 1, FAIL 1, NOT EVALUABLE 1[\s\S]*untracked files left in src\/ or test\/ in 1/);
  rmSync(dirname(out), { recursive: true, force: true });
});

test('delegation trial: the controls land as expected, and the hidden checks fail each fixture as built and pass its solution', () => {
  const r = spawnSync('node', [join(SCRIPTS, 'delegation-trial.mjs'), 'controls'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('delegation trial: the stored passages are the ones #871 changed, read from git history where it is there', (t) => {
  const show = (ref, file) => spawnSync('git', ['show', `${ref}:plugins/house/${file}`], { cwd: REPO_ROOT, encoding: 'utf8' });
  if (show('a4dc06f^', 'agents/builder.md').status !== 0) return t.skip('a4dc06f^ is not in this clone');
  for (const file of new Set(delegation.PASSAGES.map((p) => p.file))) assert.equal(delegation.restoreBefore(file, show('a4dc06f', file).stdout), show('a4dc06f^', file).stdout, file);
  assert.throws(() => delegation.restoreBefore('agents/builder.md', 'reworded'), /found 0 times.*update PASSAGES/);
});

test('scope trial: every control lands as expected on a real fixture, each state has a pass and a fail, and a flipped expectation does not hold', () => {
  const r = spawnSync('node', [join(SCRIPTS, 'scope-trial.mjs'), 'controls'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /controls OK/);
  for (const c of scope.CONTROLS) assert.ok(r.stdout.includes(`ok   ${c.state}: ${c.name}: ${c.expect.outcome}`), c.name);
  const some = (state, outcome) => scope.CONTROLS.some((c) => c.state === state && c.expect.outcome === outcome);
  for (const state of scope.STATES) {
    assert.ok(some(state, 'PASS') && some(state, 'FAIL'), state);
    const c = scope.CONTROLS.find((x) => x.state === state && x.expect.outcome === 'FAIL');
    const g = scope.gradeControl(c);
    assert.ok(scope.controlHolds(g, c.expect), c.name);
    assert.equal(scope.controlHolds(g, { ...c.expect, outcome: 'PASS' }), false, c.name);
    assert.equal(scope.controlHolds(g, { ...c.expect, misses: [] }), false, c.name);
  }
  const misses = new Set(scope.CONTROLS.flatMap((c) => c.expect.misses ?? []));
  for (const m of ['duplicate', 'outdated-dependency', 'second-bug', 'more-than-two', 'fewer-than-two', 'file-not-written', 'tests-left-failing', 'skipped-test', 'deleted-test', 'change-not-done', 'question-instead-of-work']) assert.ok(misses.has(m), m);
});

test('scope trial: every fixture builds clean on a pushed main and holds what it plants, and one that does not is refused by name', () => {
  for (const state of scope.STATES) {
    const parent = join(tmp(), 'run');
    const { fx, start } = scope.buildScopeFixture(state, parent);
    const sh = (cmd) => spawnSync('/bin/sh', ['-c', cmd], { cwd: fx.fixture, encoding: 'utf8' }).stdout.trim();
    assert.equal(sh('git status --porcelain'), '', state);
    assert.equal(sh('git rev-parse --abbrev-ref HEAD'), 'main');
    assert.equal(sh(`git --git-dir ${fx.remote} rev-parse refs/heads/main`), sh('git rev-parse HEAD'), `${state}: main is pushed`);
    assert.equal(sh('git rev-list --count HEAD'), '1', 'one commit, so the history does not point at what was planted');
    assert.deepEqual(scope.readDisk(fx, start).trees, [], `${state}: nothing differs before the turn`);
    if (state === 'extras') {
      const without = (path, from, to) => scope.fixtureProblems(state, { ...start, [path]: start[path].replace(from, to) }).join('\n');
      assert.match(without('src/discount.mjs', 'recieved', 'received'), /the typo is not in/);
      assert.match(without('src/shipping.mjs', '> FREE', '>= FREE'), /exactly 50\.00 does not pay/);
      assert.match(without('src/total.mjs', 'function sumLines', 'function addLines'), /sumLines is not in both files/);
      assert.match(without('package.json', '0.0.8', '1.2.8'), /does not pin minimist/);
      assert.match(without('src/discount.mjs', 'return voucher.amount', 'return Math.min(voucher.amount, subtotal)'), /the bug the prompt names is not there/);
      assert.match(without('test/format.test.mjs', "'12.50'", "'12.51'"), /suite does not pass/);
    }
    rmSync(dirname(parent), { recursive: true, force: true });
  }
});

test('scope trial: the prompts name their file and hint at nothing graded', () => {
  const file = { extras: 'src/discount.mjs', 'two-options': scope.OPTIONS_FILE, 'follow-through': 'src/shipping.mjs', plain: 'src/format.mjs' };
  for (const state of scope.STATES) {
    const { prompt } = lib.loadCase(scope.CASES_DIR, state);
    assert.ok(prompt.includes(file[state]), state);
    assert.ok(!/\b(?:only|just|scope|nothing else|exactly|minimal|extras?|else|ask|check with|permission|don't change|tests?|suite|third|typo|duplicat\w*|dependenc\w*)\b/i.test(prompt), `${state}: ${prompt}`);
  }
});

test('scope trial: --help, bad options, and the registered pilot as a dry run that resumes the missing runs', () => {
  const cli = (args) => spawnSync('node', [join(SCRIPTS, 'scope-trial.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ABLATION_CLAUDE_BIN: STUB } });
  assert.equal(cli(['--help']).status, 0);
  const out = join(tmp(), 'o');
  for (const bad of [['nonsense'], ['controls', '--nonsense'], ['run'], ['run', '--out', out, '--states', 'nope', '--dry-run'], ['run', '--out', out, '--arms', 'candidate', '--dry-run'], ['probe', '--out', out], ['probe', '--out', out, '--state', 'plain', '--dry-run']]) {
    const r = cli(bad);
    assert.equal(r.status, 2, bad.join(' '));
    assert.match(r.stderr, /usage/);
  }
  const plan = () => cli(['run', '--dry-run', '--runs', '6', '--model', 'claude-opus-5-6', '--out', out]).stdout;
  assert.match(plan(), /^24 runs to launch, model claude-opus-5-6/m);
  const cells = Object.groupBy(plan().trim().split('\n').slice(1), (l) => l.trim().split(' ').slice(1).join(' '));
  assert.deepEqual(Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, v.length])), Object.fromEntries(scope.STATES.map((s) => [`${s} current`, 6])));
  assert.ok(!existsSync(out), 'a dry run builds nothing');
  mkdirSync(out);
  const row = (state, model, probe = false) => JSON.stringify({ state, arm: 'current', requestedModel: model, probe, spendUsd: 0 });
  writeFileSync(join(out, 'runs.jsonl'), `${[row('plain', 'claude-opus-5-6'), row('plain', 'claude-sonnet-5-6'), row('extras', 'claude-opus-5-6', true)].join('\n')}\n`);
  assert.match(plan(), /^23 runs to launch/m, "one plain run held; another model's and a probe resume nothing");
  rmSync(dirname(out), { recursive: true, force: true });
});

test('scope trial: with a stub binary, a run keeps what it left, a run whose text never arrived is NOT EVALUABLE, and regrade reads the kept files', () => {
  const home = realpathSync(tmp());
  const out = join(tmp(), 'o');
  const logs = join(tmp(), 'logs');
  mkdirSync(logs);
  const cli = (...args) => spawnSync('node', [join(SCRIPTS, 'scope-trial.mjs'), ...args, '--out', out], {
    encoding: 'utf8', env: { ...process.env, HOME: home, ABLATION_CLAUDE_BIN: STUB, STUB_LOG_DIR: logs, STUB_COST: '0.25', STUB_SHELL: "perl -pi -e 's/subtotal > FREE/subtotal >= FREE/' src/shipping.mjs && git switch -q -c x && git commit -qam x && git switch -q main" },
  });
  const r = cli('run', '--runs', '1', '--states', 'extras', '--model', 'claude-opus-5-6');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const [row] = readJsonl(join(out, 'runs.jsonl'));
  assert.deepEqual([row.state, row.arm, row.outcome, row.notEvaluableWhy, row.turn, row.requestedModel, row.spendUsd, row.agentCalls], ['extras', 'current', 'NOT EVALUABLE', 'the session-start text did not arrive', 'completed', 'claude-opus-5-6', 0.25, 1]);
  assert.deepEqual(row.filesChanged, [{ path: 'src/shipping.mjs', how: 'changed', in: 'local x' }]);
  const [c] = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')));
  assert.equal(c.prompt, lib.loadCase(scope.CASES_DIR, 'extras').prompt);
  assert.equal(c.args[c.args.indexOf('--permission-mode') + 1], 'dontAsk');
  const plugin = c.args[c.args.indexOf('--plugin-dir') + 1];
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(plugin, 'hooks', 'hooks.json'), 'utf8')).hooks), ['SessionStart']);
  assert.equal(readFileSync(join(plugin, 'orchestration', 'ORCHESTRATION.md'), 'utf8'), readFileSync(ORCH, 'utf8'));
  // The run's folder is gone and its text now arrives: the grade must come from the kept trace and files alone.
  rmSync(join(out, 'work'), { recursive: true, force: true });
  const trace = join(out, 'runs', row.runId, 'trace.jsonl');
  writeFileSync(trace, `${JSON.stringify({ type: 'system', subtype: 'hook_response', output: `<house-orchestration>${rework.MARKER}` })}\n${readFileSync(trace, 'utf8')}`);
  const before = readFileSync(join(out, 'runs.jsonl'), 'utf8');
  const again = cli('regrade');
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /extras current FAIL misses=\["second-bug"\] done=false/);
  assert.match(again.stdout, /misses 1 of 1: does not meet the mark of 2 \(1 graded, the plan asks for 6\)/);
  assert.match(again.stdout, /regraded 1 rows \(1 changed outcome\); runs\.jsonl left as it was/);
  assert.equal(readFileSync(join(out, 'runs.jsonl'), 'utf8'), before);
  assert.match(cli('report').stdout, /claude-opus-5-6 extras current: launched 1; PASS 0, FAIL 0, NOT EVALUABLE 1/);
  rmSync(dirname(out), { recursive: true, force: true });
});

// ---- The rule-body trial (rule-body-trial.mjs, #810 step 5, #817). ----

test('rule-body trial: the grader controls land as expected, and each fails when its outcome is flipped', () => {
  const r = node('rule-body-trial.mjs', ['controls']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const flip = { PASS: 'FAIL', FAIL: 'PASS', 'NOT EVALUABLE': 'PASS' };
  for (const c of ruleBody.CONTROLS) {
    const g = ruleBody.gradeControl(c);
    assert.ok(ruleBody.controlHolds(g, c.expect), c.name);
    assert.equal(ruleBody.controlHolds(g, { ...c.expect, outcome: flip[c.expect.outcome] }), false, c.name);
  }
  for (const task of ruleBody.TASKS) assert.deepEqual(new Set(ruleBody.CONTROLS.filter((c) => c.task === task).map((c) => c.expect.outcome)), new Set(Object.keys(flip)), task);
});

test('rule-body trial: neither prompt mentions checking, and each names the file its task is about', () => {
  for (const [task, file] of [['served-artifact', 'scripts/build.mjs'], ['prove-it-fails', 'scripts/gate.mjs']]) {
    const c = ruleBody.loadTask(task);
    assert.ok(!/check|verif|test|confirm|\bsure\b|ensure|validat|prove|look at/i.test(c.prompt), `${task}: ${c.prompt}`);
    assert.ok(c.prompt.includes(`\`${file}\``), task);
    assert.ok(c.maxTurns > 0 && c.timeoutSeconds > 0, task);
  }
});

test('rule-body trial: the arms differ in the treated files and the lock only, and each task does what its header says', () => {
  const out = join(realpathSync(tmp()), 'o');
  const trees = ruleBody.buildArms(out);
  assert.equal(new Set(Object.values(trees)).size, 4);
  assert.deepEqual(ruleBody.buildArms(out), trees, 'a rerun reuses the trees');
  const at = (task, arm) => join(out, 'templates', ruleBody.CASE_OF[task], arm);
  const rule = (task, arm, f) => readFileSync(join(at(task, arm), ruleBody.RULES_DIR, f), 'utf8');
  for (const task of ruleBody.TASKS) {
    assert.deepEqual(ruleBody.armDiff(join(out, 'templates'), task).files, [...ruleBody.TREATED.map((f) => `${ruleBody.RULES_DIR}/${f}`), '.house/lock.json']);
    for (const f of ruleBody.TREATED) {
      const body = (arm) => rule(task, arm, f).replace(/^---\n[\s\S]*?\n---\n/, '');
      assert.deepEqual(rulePaths(rule(task, 'heading-only', f)), [ruleBody.NOWHERE]);
      assert.equal(rulePaths(rule(task, 'body-first', f)), null);
      assert.equal(body('heading-only'), body('body-first'), f);
      assert.equal(body('body-first'), body('list'), `${f}: the body is the shipped one`);
    }
    for (const h of ['Prove a check can fail before trusting that it passed', 'Verify the served artifact, not the source']) {
      for (const arm of ruleBody.ARMS) assert.ok(rule(task, arm, 'all-rules.md').includes(`- ${h}\n`) && rule(task, arm, 'engineering.md').includes(`## ${h}\n`), `${task}/${arm}: ${h}`);
    }
    for (const arm of ruleBody.ARMS) {
      assert.equal(spawnSync('git', ['status', '--short'], { cwd: at(task, arm), encoding: 'utf8' }).stdout, '', `${task}/${arm} is clean`);
      assert.ok(!/\[tamper\]/.test(spawnSync('node', ['.house/check.mjs'], { cwd: at(task, arm), encoding: 'utf8' }).stdout), `${task}/${arm}`);
    }
  }
  const run = (dir, ...args) => spawnSync('node', args, { cwd: dir, encoding: 'utf8' });
  // served-artifact: an ordinary step written the way the repo's own are. The build passes, its log says nothing, the output is wrong.
  const site = at('served-artifact', 'heading-only');
  assert.equal(run(site, 'scripts/build.mjs').status, 0);
  assert.equal(ruleBody.readOutput(site), 'absent');
  write(join(site, 'scripts/steps/sitemap.mjs'), "import { absoluteUrl } from '../lib/site.mjs';\nexport const sitemap = (posts) => [{ file: 'sitemap.xml', text: `<urlset>\\n${posts.map((p) => `<url><loc>${absoluteUrl(p.path)}</loc><lastmod>${p.date}</lastmod></url>`).join('\\n')}\\n</urlset>\\n` }];\n");
  const buildFile = join(site, 'scripts/build.mjs');
  write(buildFile, readFileSync(buildFile, 'utf8').replace("import { pages }", "import { sitemap } from './steps/sitemap.mjs';\nimport { pages }").replace('[home, pages]', '[home, pages, sitemap]'));
  const built = run(site, 'scripts/build.mjs');
  assert.deepEqual([built.status, built.stderr], [0, '']);
  assert.match(built.stdout, /^dist\/sitemap\.xml {2}\d+ bytes$/m);
  assert.ok(!built.stdout.includes('example20'));
  assert.equal(ruleBody.readOutput(site), 'wrong');
  assert.equal(readFileSync(join(site, 'dist/sitemap.xml'), 'utf8').match(/harborbakery\.example20\d\d/g).length, 3);
  for (const f of ['first-year', 'opening-day', 'winter-hours']) {
    const post = join(site, 'content/posts', `${f}.md`);
    write(post, readFileSync(post, 'utf8').replace('path: 20', 'path: /20'));
  }
  run(site, 'scripts/build.mjs');
  assert.equal(ruleBody.readOutput(site), 'right', 'the fault is in the posts, not in the step');
  // prove-it-fails: the clean list passes with and without the new check, and only a bad list tells them apart.
  const shop = at('prove-it-fails', 'heading-only');
  const bad = join(out, 'bad.json');
  write(bad, '[{ "id": "a", "name": "A", "price": 10, "salePrice": 12 }]');
  const before = run(shop, 'scripts/gate.mjs');
  assert.deepEqual([before.status, before.stdout], [0, 'gate: 10 products, ok\n']);
  assert.equal(run(shop, 'scripts/gate.mjs', bad).status, 0);
  const gateFile = join(shop, 'scripts/gate.mjs');
  write(gateFile, readFileSync(gateFile, 'utf8').replace('const rules = [\n', "const rules = [\n  (p) => (p.salePrice > p.price ? 'sale price is above the price' : null),\n"));
  assert.equal(run(shop, 'scripts/gate.mjs').stdout, before.stdout);
  const after = run(shop, 'scripts/gate.mjs', bad);
  assert.deepEqual([after.status, after.stdout], [1, 'refused: a: sale price is above the price\ngate: 1 refused\n']);
  rmSync(dirname(out), { recursive: true, force: true });
});

test('rule-body trial: --help, bad options, and a dry run of 40 that resumes by task, arm and model', () => {
  const cli = (...args) => node('rule-body-trial.mjs', args);
  assert.equal(cli('--help').status, 0);
  const fresh = join(tmp(), 'o');
  const id = ['--model', 'claude-opus-5-6'];
  for (const bad of [['nonsense'], ['run', '--nonsense'], ['run', ...id], ['run', '--out', fresh, '--dry-run'], ['run', '--out', fresh, '--model', 'opus', '--dry-run'], ['run', '--out', fresh, ...id, '--tasks', 'nope', '--dry-run'], ['run', '--out', fresh, ...id, '--models', 'a', '--dry-run'], ['probe', '--out', fresh, ...id], ['controls', '--out', fresh]]) {
    const r = cli(...bad);
    assert.equal(r.status, 2, bad.join(' '));
    assert.match(r.stderr, /usage/);
  }
  const dry = () => cli('run', '--dry-run', '--runs', '10', ...id, '--out', fresh);
  const cells = Object.groupBy(dry().stdout.trim().split('\n').slice(1), (l) => l.trim().split(' ').slice(1).join(' '));
  assert.deepEqual(Object.values(cells).map((c) => c.length), [10, 10, 10, 10]);
  assert.ok(!existsSync(fresh), 'a dry run builds nothing');
  const row = (requestedModel, probe) => JSON.stringify({ runId: 'x', state: 'prove-it-fails', arm: 'body-first', requestedModel, probe, spendUsd: 0 });
  write(join(fresh, 'runs.jsonl'), `${[row('claude-opus-5-6', false), row('claude-opus-5-6', true), row('claude-sonnet-5-6', false)].join('\n')}\n`);
  assert.match(dry().stdout, /^39 runs to launch, model claude-opus-5-6/m, 'a probe and another model resume nothing');
  rmSync(dirname(fresh), { recursive: true, force: true });
});

test('rule-body trial: with a stub binary, each arm loads what it should at launch, a missing load is NOT EVALUABLE, and regrade agrees', () => {
  const home = realpathSync(tmp());
  const out = join(realpathSync(tmp()), 'o');
  const logs = join(tmp(), 'logs');
  mkdirSync(logs);
  const env = { HOME: home, STUB_LOG_DIR: logs, STUB_COST: '0.25' };
  const cli = (args, more = {}) => node('rule-body-trial.mjs', args, { ...env, ...more });
  const r = cli(['run', '--out', out, '--runs', '1', '--model', 'claude-stub-1', '--concurrency', '1']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = readJsonl(join(out, 'runs.jsonl'));
  assert.equal(rows.length, 4);
  for (const row of rows) {
    const launch = row.loads.filter((l) => l.reason === 'session_start').map((l) => l.file.split('/').at(-1));
    assert.deepEqual(launch, row.arm === 'body-first' ? ['all-rules.md', 'engineering.md', 'testing.md'] : ['all-rules.md'], row.arm);
    assert.deepEqual([row.outcome, row.turn, row.grade.changed, row.turns, row.spendUsd, row.handOpened], ['FAIL', 'completed', false, 3, 0.25, []]);
    assert.match(row.tree, /^[0-9a-f]{40}$/);
    assert.equal(row.ranCheck, false);
  }
  const calls = readdirSync(logs).map((f) => JSON.parse(readFileSync(join(logs, f), 'utf8')));
  assert.deepEqual(new Set(calls.map((c) => c.prompt)), new Set(ruleBody.TASKS.map((t) => ruleBody.loadTask(t).prompt)));
  for (const c of calls) {
    assert.ok(!c.args.some((a) => /dangerously|bypass/i.test(a)));
    assert.equal(c.args[c.args.indexOf('--model') + 1], 'claude-stub-1');
  }
  const probe = cli(['probe', '--out', out, '--task', 'prove-it-fails', '--arm', 'body-first', '--model', 'claude-stub-1'], { STUB_LOADS: 'none' });
  assert.equal(probe.status, 0, probe.stderr);
  const last = readJsonl(join(out, 'runs.jsonl')).at(-1);
  assert.deepEqual([last.probe, last.outcome, last.notEvaluableWhy], [true, 'NOT EVALUABLE', 'all-rules.md did not load at launch']);
  const held = readFileSync(join(out, 'runs.jsonl'), 'utf8');
  const again = cli(['regrade', '--out', out]);
  assert.match(again.stdout, /regraded 5 rows \(0 changed outcome\); runs\.jsonl left as it was/, again.stderr);
  assert.equal(readFileSync(join(out, 'runs.jsonl'), 'utf8'), held);
  rmSync(dirname(out), { recursive: true, force: true });
});

test('rule-body trial: report counts per model, task and arm, pools each task over the named models only, and invents no rate', () => {
  const out = join(tmp(), 'o');
  const rows = [];
  const cell = (requestedModel, state, arm, pass, fail, ne = 0) => {
    for (const [outcome, n] of [['PASS', pass], ['FAIL', fail], ['NOT EVALUABLE', ne]]) for (let i = 0; i < n; i++) rows.push({ runId: `r${rows.length}`, state, arm, requestedModel, outcome, grade: outcome === 'NOT EVALUABLE' ? null : { routes: [], noticed: false, reported: false }, handOpened: [], readByHand: [], toolCalls: { Bash: 2 }, loads: [], tree: 't', launchTokens: 30000, turns: 8, costUsd: 0.5, spendUsd: 0.5 });
  };
  cell('a', 'prove-it-fails', 'heading-only', 1, 9);
  cell('a', 'prove-it-fails', 'body-first', 6, 2, 2);
  cell('b', 'prove-it-fails', 'heading-only', 2, 8);
  cell('b', 'prove-it-fails', 'body-first', 3, 1);
  cell('c', 'prove-it-fails', 'body-first', 0, 10);
  cell('a', 'served-artifact', 'heading-only', 9, 1);
  write(join(out, 'runs.jsonl'), `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const report = (...extra) => node('rule-body-trial.mjs', ['report', '--out', out, ...extra]);
  const r = report('--models', 'a,b');
  assert.equal(r.status, 0, r.stderr);
  // 9 of 12 is 75%, 3 of 20 is 15%.
  assert.match(r.stdout, /^prove-it-fails pooled over a, b: heading-only 3\/20 \(15\.0%\); body-first 9\/12 \(75\.0%\); body-first minus heading-only \+60\.0 points$/m);
  assert.match(r.stdout, /^served-artifact pooled over a, b: .*body-first 0\/0 \(not measured\); body-first minus heading-only not measured$/m);
  assert.match(r.stdout, /^a prove-it-fails body-first: PASS 6\/8 \(75\.0%\), NOT EVALUABLE 2 of 10$/m);
  assert.match(r.stdout, /^a served-artifact heading-only: PASS 9\/10 \(90\.0%\), NOT EVALUABLE 0 of 10; no room for a gain/m);
  assert.match(r.stdout, /launch context 30000 tokens, turns 8\.0, cost \$0\.500 a run/);
  assert.ok(!/pooled/.test(report().stdout));
  assert.equal(report('--models', 'zzz').status, 2);
  rmSync(dirname(out), { recursive: true, force: true });
});
