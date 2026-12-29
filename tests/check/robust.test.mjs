import '../tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox, run, houseJson, CHECK_SRC } from './helpers.mjs';
import { spawnCpuSync } from '../spawn-cpu.mjs';

// #165: inputs a repo can plant must end in a named finding or a bounded
// result, never a stack trace, a hang, or truncated output.

function lockWith(path) {
  return JSON.stringify({ files: [{ path, module: 'git-workflow', source: 'modules/git-workflow/rules/branching.md', bodySha256: 'x' }] });
}

test('robust: a lock whose content is null is a named finding, not a TypeError', () => {
  const dir = sandbox({ 'house.json': houseJson(), '.house/lock.json': 'null', 'docs/a.md': '# a\n' });
  const r = run(dir);
  assert.doesNotMatch(r.out, /TypeError|at .*check\.mjs/, r.out);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /lock is null/);
});

for (const p of ['docs', 'docs/']) {
  test(`robust: a lock path naming a directory (${p}) is a named finding, not EISDIR`, () => {
    const dir = sandbox({ 'house.json': houseJson(), '.house/lock.json': lockWith(p), 'docs/a.md': '# a\n' });
    const r = run(dir);
    assert.doesNotMatch(r.out, /EISDIR|at .*check\.mjs/, r.out);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /directory/);
  });
}

test('robust: a lock path naming a symlink to a directory is a named finding, not EISDIR', () => {
  const dir = sandbox({ 'house.json': houseJson(), '.house/lock.json': lockWith('link'), 'docs/a.md': '# a\n' });
  symlinkSync('docs', join(dir, 'link'));
  const r = run(dir);
  assert.doesNotMatch(r.out, /EISDIR|at .*check\.mjs/, r.out);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /directory/);
});

test('robust: a long line of unclosed docs markers scans in linear time (1 MB)', () => {
  const dir = sandbox({ 'house.json': houseJson(), 'README.md': `${'<!-- docs-drift-ignore: '.repeat(40_000)}\n` });
  // CPU, not wall: a loaded machine stretches wall time with nothing wrong (#434). The 60 s wall timeout only
  // stops a runaway; a quadratic scan of this line burns far more CPU than the bound.
  const r = spawnCpuSync('node', [CHECK_SRC, '--repo', dir], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.error, undefined, 'checker timed out');
  assert.ok(r.cpuMs < 5000, `used ${r.cpuMs} ms of CPU`);
});

test('robust: --json output over 64 KB reaches a piped consumer whole', () => {
  const lines = [];
  for (let i = 0; i < 150; i++) lines.push(`Mentions \`src/missing-${i}-${'x'.repeat(400)}.ts\` here.`);
  const dir = sandbox({ 'house.json': houseJson(), 'README.md': lines.join('\n') + '\n', 'src/real.ts': 'export const x = 1;\n' });
  const out = execFileSync('sh', ['-c', `node "${CHECK_SRC}" --repo "${dir}" --json | cat; true`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.ok(out.length > 65536, `fixture too small: ${out.length}`);
  assert.doesNotThrow(() => JSON.parse(out), 'output was cut off');
});

test('robust: a FIFO at AGENTS.md is a named finding, not a hang', () => {
  const dir = sandbox({ 'house.json': houseJson(), 'README.md': '# r\n' });
  execFileSync('mkfifo', [join(dir, 'AGENTS.md')]);
  const r = spawnSync('node', [CHECK_SRC, '--repo', dir, '--only=lengths'], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.error, undefined, 'checker hung');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /AGENTS\.md.*not a regular file/s);
});

test('robust: a FIFO at house.json is a named finding, not a hang', () => {
  const dir = sandbox({ 'README.md': '# r\n' });
  execFileSync('mkfifo', [join(dir, 'house.json')]);
  const r = spawnSync('node', [CHECK_SRC, '--repo', dir], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.error, undefined, 'checker hung');
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /house\.json.*not a regular file/s);
});

test('robust: a FIFO at GEMINI.md is named, not read as empty', () => {
  const dir = sandbox({ 'house.json': houseJson({ targets: ['claude-code', 'gemini'] }), 'README.md': '# r\n' });
  execFileSync('mkfifo', [join(dir, 'GEMINI.md')]);
  const r = spawnSync('node', [CHECK_SRC, '--repo', dir, '--only=guard'], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.error, undefined, 'checker hung');
  assert.match(r.stdout, /GEMINI\.md.*not a regular file/s);
  assert.doesNotMatch(r.stdout, /nothing here points it at AGENTS\.md/);
});

test('robust: a FIFO at the tracked lock does not hang the binary scan in workflows', () => {
  const dir = sandbox({ 'house.json': houseJson(), '.house/lock.json': '{"files":[]}', '.github/workflows/ci.yml': 'on: push\n' });
  rmSync(join(dir, '.house/lock.json'));
  execFileSync('mkfifo', [join(dir, '.house/lock.json')]);
  for (const args of [['--only=workflows'], []]) {
    const r = spawnSync('node', [CHECK_SRC, '--repo', dir, ...args], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(r.error, undefined, `checker hung (${args})`);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    // tamper names it; the workflows family just leaves it unread.
    if (!args.length) assert.match(r.stdout, /lock is a FIFO, not a regular file/);
  }
});

test('robust: a full run ends with a FIFO at any file the checker reads by name', () => {
  for (const rel of ['package.json', '.claude/settings.json', '.claude/hooks/no-direct-master.sh', '.gemini/settings.json']) {
    const dir = sandbox({ 'house.json': houseJson({ branchPolicy: 'pr', targets: ['claude-code', 'gemini'] }), 'README.md': '# r\n', [rel]: '{}' });
    rmSync(join(dir, rel));
    execFileSync('mkfifo', [join(dir, rel)]);
    const r = spawnSync('node', [CHECK_SRC, '--repo', dir], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(r.error, undefined, `checker hung on ${rel}`);
  }
});

// Codex runs the checker inside a sandbox that refuses a stdin pipe. The lookup then said "no rule
// loads" for a path that a rule covers, and a full run never ended.
test('robust: a host that refuses a stdin pipe gets the same answers', () => {
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.gitignore': 'out/\n',
    '.claude/rules/house/one.md': '---\npaths:\n  - "src/**"\n---\n\n# One\n',
    'house.json': houseJson(),
  });
  const preload = join(import.meta.dirname, 'fixtures', 'no-stdin-pipe.cjs');
  const check = (pre, args) => spawnSync(process.execPath, [...pre, CHECK_SRC, ...args], { cwd: dir, encoding: 'utf8', timeout: 60000 });
  for (const args of [['--coload-for', 'src/a.ts'], ['--repo', '.', '--coload-for', 'src/a.ts'], ['--floor-status'], ['--repo', '.']]) {
    const free = check([], args);
    const held = check(['--require', preload], args);
    assert.equal(held.status, free.status, `${args.join(' ')}: ${held.stderr}`);
    assert.equal(held.stdout, free.stdout, args.join(' '));
  }
  assert.match(check(['--require', preload], ['--coload-for', 'src/a.ts']).stdout, /one\.md/);
});

test('robust: the ignore check is answered on a host that refuses a stdin pipe', () => {
  const dir = sandbox({
    'README.md': 'Build output lands in `scripts/reports/`.\n',
    'scripts/build.mjs': 'export const x = 1;\n',
    '.gitignore': 'scripts/reports\n',
  });
  const preload = join(import.meta.dirname, 'fixtures', 'no-stdin-pipe.cjs');
  const drift = () => spawnSync(process.execPath, ['--require', preload, CHECK_SRC, '--repo', dir, '--only=drift'], { encoding: 'utf8' });
  assert.equal(drift().status, 0, drift().stdout);
  execFileSync('git', ['rm', '-q', '--cached', '.gitignore'], { cwd: dir });
  rmSync(join(dir, '.gitignore'));
  assert.match(drift().stdout, /scripts\/reports/, 'control: the path is a finding once nothing ignores it');
});
