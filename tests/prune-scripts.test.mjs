// Gates the prune scripts under research/test-reduction/scripts/ against their
// own fixtures (#783). prune-apply.mjs decides which test code is deleted in
// adopter repos, and its fixtures were run only by hand. Every case runs the
// real script as a subprocess on a throwaway copy of the fixtures and asserts
// the exit code, the removed counts the scripts' README states, that the
// tests left are exactly the ones not listed, and that a refusing run changes
// no file.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, readdirSync, statSync, realpathSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..', 'research', 'test-reduction', 'scripts');
const FIXTURES = join(SCRIPTS, 'fixtures');
const APPLY_FIXTURES = join(FIXTURES, 'apply');

const run = (script, args, cwd) =>
  spawnSync(process.execPath, [join(SCRIPTS, script), ...args], { cwd, encoding: 'utf8' });

// prune-apply refuses a repo dir that resolves outside itself, so the copy must
// be a real path (the sandbox TMPDIR can sit behind a symlink).
const copyApply = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'prune-apply-')));
  const repo = join(root, 'repo');
  cpSync(APPLY_FIXTURES, repo, { recursive: true });
  return { root, repo };
};

const snapshot = (dir, base = dir, out = {}) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) snapshot(p, base, out);
    else out[p.slice(base.length)] = readFileSync(p, 'utf8');
  }
  return out;
};

const countTests = (files) =>
  Object.entries(files)
    .filter(([f]) => /\.(ts|mts)$/.test(f))
    .reduce((n, [, text]) => n + (text.match(/\b(?:it|test)(?:\.(?:only|skip|concurrent))?\(/g) || []).length, 0);

const apply = (listName) => {
  const { root, repo } = copyApply();
  const before = snapshot(repo);
  const list = JSON.parse(readFileSync(join(APPLY_FIXTURES, listName), 'utf8')).list;
  const manifest = join(root, 'manifest.md');
  const r = run('prune-apply.mjs', [join(APPLY_FIXTURES, listName), repo, '--manifest', manifest], root);
  return { r, repo, before, after: snapshot(repo), list, manifest };
};

// [list fixture, tests removed, describes removed, warnings that must appear]
const SUCCEEDS = [
  ['list.json', 4, 2, []],
  ['list-offbyone.json', 1, 0, []],
  ['list-spellings.json', 2, 0, []],
  ['list-hidden.json', 3, 0, ['hidden.ts:4: describe', 'hidden.ts:14: describe', 'hidden.ts:24: describe']],
  ['list-setup.json', 5, 3, ['setup-suite.ts:33: describe', 'possibly unused import: helper']],
];

for (const [listName, tests, describes, warnings] of SUCCEEDS) {
  test(`prune-apply ${listName} removes ${tests} tests and ${describes} describes, and only the listed ones`, () => {
    const { r, before, after, list, manifest } = apply(listName);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`removed ${tests} tests, ${describes} empty describes, 1 files; list has ${list.length}`));
    assert.equal(list.length, tests);
    assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
    assert.equal(countTests(before) - countTests(after), tests, 'tests left must be exactly the unlisted ones');
    const changed = Object.keys(before).filter((f) => before[f] !== after[f]);
    assert.equal(changed.length, 1, `only the listed file may change, changed: ${changed}`);
    for (const w of warnings) assert.ok((r.stdout + r.stderr).includes(w), `missing warning: ${w}`);
    assert.ok(existsSync(manifest), 'manifest written');
  });
}

const REFUSES = [
  'list-ambiguous.json', 'list-bad.json', 'list-broken.json', 'list-cross.json',
  'list-template.json', 'list-title.json', 'list-twice.json', 'list-unbraced.json',
];

for (const listName of REFUSES) {
  test(`prune-apply ${listName} exits 1 and changes no file`, () => {
    const { r, before, after, manifest } = apply(listName);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.deepEqual(after, before);
    assert.equal(existsSync(manifest), false, 'a refusing run writes no manifest');
  });
}

test('every apply list fixture is covered by a case above', () => {
  const listed = new Set([...SUCCEEDS.map(([n]) => n), ...REFUSES]);
  const onDisk = readdirSync(APPLY_FIXTURES).filter((f) => /^list.*\.json$/.test(f));
  assert.deepEqual([...listed].sort(), onDisk.sort());
});

test('prune-list lists only the unchosen B declaration and honours --keep', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'prune-list-')));
  const out = join(root, 'list.json');
  const r = run('prune-list.mjs', [join(FIXTURES, 'list-report.json'), '--keep', 'tests/keep/**', '--out', out], root);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(got.list.map((e) => [e.file, e.line]), [['tests/calc.test.ts', 11]]);
  assert.equal(got.counts.listed, 1);
  assert.equal(got.counts.keptByGlob, 1);
});

test('prune-list exits 2 on a --keep glob that matches no test file', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'prune-list-')));
  const r = run('prune-list.mjs', [join(FIXTURES, 'list-report.json'), '--keep', 'nothing/**', '--out', join(root, 'l.json')], root);
  assert.equal(r.status, 2, r.stdout + r.stderr);
});

const COMPARE = [
  ['compare-after-lost.json', 1, /2 lost/],
  ['compare-after-renumbered.json', 0, /^0 lost$/m],
  ['compare-empty.json', 2, /no mutants/],
  ['compare-nofiles.json', 2, /no files object/],
];

for (const [after, status, pattern] of COMPARE) {
  test(`prune-compare before against ${after} exits ${status}`, () => {
    const r = run('prune-compare.mjs', [join(FIXTURES, 'compare-before.json'), join(FIXTURES, after)], SCRIPTS);
    assert.equal(r.status, status, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, pattern);
  });
}
