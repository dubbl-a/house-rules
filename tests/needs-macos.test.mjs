// Tests for scripts/needs-macos.mjs and for how the `verify` job in .github/workflows/ci.yml reads its answer: the
// script end to end in a throwaway repo, and the job's own shell text, taken from the workflow file.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WATCHED } from '../scripts/needs-macos.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts', 'needs-macos.mjs');
const WORKFLOW = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');

/** A repo whose origin/main is one commit behind a commit that writes `files`. */
function changed(...files) {
  const dir = mkdtempSync(join(tmpdir(), 'needs-macos-'));
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'pipe' });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  for (const f of files) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), 'x\n');
    git('add', '-f', f);
  }
  git('commit', '-q', '-m', 'change');
  return dir;
}

/** Moves a file in a repo from changed(), after making its commit the base. */
function moved(from, to) {
  const dir = changed(from);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('mv', from, to);
  return dir;
}

/** What the script writes to $GITHUB_OUTPUT for a pull request into `base`. */
function answer(dir, base = 'main') {
  const out = join(dir, 'output');
  const r = spawnSync('node', [SCRIPT, dir], { encoding: 'utf8', env: { ...process.env, GITHUB_BASE_REF: base, GITHUB_OUTPUT: out } });
  assert.equal(r.status, 0, r.stderr);
  return readFileSync(out, 'utf8');
}

test('a change to any watched path needs a Mac', () => {
  for (const w of WATCHED) assert.equal(answer(changed('README.md', w.endsWith('/') ? `${w}file` : w)), 'needed=true\n', w);
});

test('a file name git would quote, and a file moved out of a watched folder, need a Mac', () => {
  assert.equal(answer(changed('plugins/house/modules/github/files/githooks/pre-commit.d/30-caf\u00e9')), 'needed=true\n');
  assert.equal(answer(moved('tests/hooks/run.sh', 'run.sh')), 'needed=true\n');
});

test('a version bump, docs and rule text need none', () => {
  assert.equal(answer(changed('plugins/house/.claude-plugin/plugin.json', 'CHANGELOG.md', 'house.json', 'package-lock.json', 'plugins/house/modules/github/rules/github.md')), 'needed=false\n');
});

test('a base that cannot be found, or no pull request, needs a Mac', () => {
  assert.equal(answer(changed('README.md'), 'gone'), 'needed=true\n');
  assert.equal(answer(changed('README.md'), ''), 'needed=true\n');
});

test('the list covers the macOS suites and every plugin path they name, and each entry exists', () => {
  const suites = ['tests/hooks/run.sh', 'tests/hooks/cloud-arming.sh', 'tests/hooks/wall-clock.sh', 'tests/githooks/run.sh', 'tests/githooks/matrix.sh', 'tests/templates/pre-commit.test.sh'];
  const named = suites.flatMap((s) => [...readFileSync(join(ROOT, s), 'utf8').matchAll(/\/(plugins\/house\/[\w./-]+)/g)].map((m) => m[1]));
  assert.ok(named.length >= suites.length, `only ${named.length} plugin paths found in the suites`);
  for (const p of new Set([...suites, 'tests/git-quiet.sh', ...named])) assert.ok(WATCHED.some((w) => `${p}/`.startsWith(w) || p.startsWith(w)), `${p} is a macOS suite or read by one, and not watched`);
  for (const w of WATCHED) assert.ok(existsSync(join(ROOT, w)), `${w} is watched and gone`);
});

test('verify passes on a skipped macOS job only when no Mac was needed, and fails on every other result', () => {
  const step = WORKFLOW.slice(WORKFLOW.indexOf('- name: Every job passed'));
  const script = step.slice(step.indexOf('run: |\n') + 7).replace(/^ {10}/gm, '');
  const verify = (macos, needed, other = 'success') => spawnSync('bash', ['-e', '-c', script], { env: { PATH: process.env.PATH, RESULTS: `success ${other} ${macos}`, MACOS: macos, MACOS_NEEDED: needed } }).status === 0;
  assert.equal(verify('success', 'true'), true);
  assert.equal(verify('skipped', 'false'), true);
  for (const [macos, needed] of [['skipped', 'true'], ['skipped', ''], ['cancelled', 'true'], ['cancelled', 'false'], ['failure', 'true']]) assert.equal(verify(macos, needed), false, `${macos}, needed=${needed}`);
  for (const other of ['skipped', 'cancelled', 'failure']) {
    assert.equal(verify('skipped', 'false', other), false, `another job ${other}`);
    assert.equal(verify('success', 'true', other), false, `another job ${other}, macOS ran`);
  }
});

test('verify waits for every other job in the workflow', () => {
  const jobs = [...WORKFLOW.slice(WORKFLOW.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]).filter((j) => j !== 'verify');
  const needs = WORKFLOW.slice(WORKFLOW.indexOf('\n  verify:\n')).match(/needs: \[(.*)\]/)[1].split(', ');
  assert.deepEqual([...needs].sort(), [...jobs].sort());
});
