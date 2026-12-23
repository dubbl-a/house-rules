// Gates research/test-reduction/scripts/growth-count.mjs (#746), whose counts are
// published. The fixture is a small repo built here with fixed commit dates: one
// change outside the before window, one inside it, the start commit, a change
// landed through a merge commit (the counting trap), a case added with no new
// declaration, and a removal set aside.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'research', 'test-reduction', 'scripts', 'growth-count.mjs');

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
};

const decls = (...names) => names.map((n) => `test('${n}', () => {});\n`).join('');

test('growth-count: merged work counts, windows are equal length, set-aside changes stay out of the totals', () => {
  const repo = mkdtempSync(join(tmpdir(), 'growth-'));
  const git = (day, ...args) => {
    const date = `2026-03-${day}T12:00:00Z`;
    return execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim();
  };
  const commit = (day, title, files) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(repo, name), text);
    git(day, 'add', ...Object.keys(files));
    git(day, 'commit', '-q', '-m', title);
    return git(day, 'rev-parse', 'HEAD');
  };

  git('01', 'init', '-q', '-b', 'main');
  mkdirSync(join(repo, 'tests'));
  commit('01', 'too old for either window', { 'a.test.mjs': decls('one') });
  commit('08', 'before', { 'a.test.mjs': decls('one', 'two', 'three'), 'a.mjs': 'export const a = 1;\nexport const b = 2;\n' });
  const start = commit('10', 'start', { 'notes.md': 'sync\n' });
  git('11', 'switch', '-q', '-c', 'side');
  commit('11', 'on the branch', { 'a.test.mjs': decls('one', 'two', 'three', 'four'), 'tests/helper.mjs': 'export {};\n' });
  git('11', 'switch', '-q', 'main');
  git('11', 'merge', '-q', '--no-ff', '-m', 'merged', 'side');
  commit('12', 'a table, not a counted declaration', { 'a.test.mjs': `${decls('one', 'two', 'three', 'four')}test.each([1])('t', () => {});\n` });
  const removal = commit('13', 'removal', { 'a.test.mjs': decls('one') });

  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: ENV });
  const r = run('--apart', removal.slice(0, 10), `repo-a=${repo}@${start}..main`);
  assert.equal(r.status, 0, r.stderr);
  const { before, after } = JSON.parse(r.stdout).repos['repo-a'];

  // Start is the 10th and the tip the 13th, so the before window opens on the 7th.
  assert.deepEqual(before.summary, {
    changes: 1, added: 2, mean: 2, median: 2, removed: 0, removedShare: 0,
    zeroAdded: 0, tenPlus: 0, tableLines: 0, testLines: 2, codeLines: 4, testLineShare: 0.5,
  });
  assert.deepEqual(after.summary, {
    changes: 2, added: 1, mean: 0.5, median: 0.5, removed: 0, removedShare: 0,
    zeroAdded: 1, tenPlus: 0, tableLines: 1, testLines: 3, codeLines: 3, testLineShare: 1,
  });
  assert.deepEqual(after.apart.map((c) => [c.title, c.added, c.removed]), [['removal', 0, 3]]);
  assert.equal(after.withApart.removed, 3);

  // A change two repos share (one split out of the other) is pooled once.
  const both = run(`repo-a=${repo}@${start}..main`, `repo-b=${repo}@${start}..main`);
  assert.equal(JSON.parse(both.stdout).pooled.after.summary.changes, 3);

  // A mistyped set-aside sha must not pass as "nothing to set aside".
  assert.equal(run('--apart', 'ffffffffff', `repo-a=${repo}@${start}..main`).status, 2);
});
