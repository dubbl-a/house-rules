// Tests for scripts/coload-headroom.mjs: the CLI on fixture files, plus the
// real checker's --json run on a throwaway repo whose worst co-load set sits
// one line under its ceiling, and a text check on how the workflow calls it
// (the workflow cannot run in a test).

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SCRIPT = join(ROOT, 'scripts', 'coload-headroom.mjs');
const CHECKER = join(ROOT, 'plugins', 'house', 'payload', 'check.mjs');

function line(checkText, houseText) {
  const dir = mkdtempSync(join(tmpdir(), 'coload-headroom-'));
  const check = join(dir, 'check.json');
  const house = join(dir, 'house.json');
  if (checkText !== null) writeFileSync(check, checkText);
  if (houseText !== null) writeFileSync(house, houseText);
  const r = spawnSync('node', [SCRIPT, check, house], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trimEnd() };
}
const worst = (sum, path = 'src/a.ts') => JSON.stringify({ coloadWorst: { sum, path, rules: [] } });
const houseWith = (max) => JSON.stringify({ modules: { docs: { config: max === undefined ? {} : { maxCoLoadLines: max } } } });

test('worst set under the default ceiling prints its headroom', () => {
  const r = line(worst(399), houseWith());
  assert.equal(r.code, 0);
  assert.equal(r.out, 'Co-load lines: worst set 399 of 400, 1 line of headroom, e.g. `src/a.ts`.');
});

test('a configured ceiling is read from house.json', () => {
  assert.match(line(worst(380), houseWith(500)).out, /worst set 380 of 500, 120 lines of headroom/);
});

test('a set over the ceiling reads as over, and still exits 0', () => {
  const r = line(worst(402), houseWith());
  assert.equal(r.code, 0);
  assert.match(r.out, /worst set 402 of 400, 2 lines over/);
});

test('missing or unparseable input prints not available and exits 0', () => {
  assert.equal(line(null, houseWith()).out, 'Co-load lines: not available.');
  assert.equal(line('not json', houseWith()).out, 'Co-load lines: not available.');
});

test('no rule on any path prints that, not a number', () => {
  assert.equal(line(JSON.stringify({ coloadWorst: null }), houseWith()).out, 'Co-load lines: no rule loads on any path.');
});

test('a path with a backtick cannot close the code span', () => {
  assert.doesNotMatch(line(worst(10, 'a`b\nc.md'), houseWith()).out, /a`b|\n/);
});

test('real checker output on a repo one line under its ceiling', () => {
  const repo = mkdtempSync(join(tmpdir(), 'coload-headroom-repo-'));
  const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  git('init', '-q');
  mkdirSync(join(repo, '.claude', 'rules'), { recursive: true });
  writeFileSync(join(repo, '.claude', 'rules', 'own.md'), `${Array.from({ length: 399 }, (_, i) => `line ${i}`).join('\n')}\n`);
  writeFileSync(join(repo, 'a.txt'), 'x\n');
  writeFileSync(join(repo, 'house.json'), JSON.stringify({ version: 1 }));
  git('add', '-A');
  const run = spawnSync('node', [CHECKER, '--only=coload', '--json', '--repo', repo], { encoding: 'utf8' });
  const check = join(repo, '..', `${repo.split('/').pop()}-check.json`);
  writeFileSync(check, run.stdout);
  const r = spawnSync('node', [SCRIPT, check, join(repo, 'house.json')], { encoding: 'utf8' });
  assert.match(r.stdout, /worst set 399 of 400, 1 line of headroom/);
});

test('adopter-preflight calls the script and keeps it from failing the step', () => {
  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'adopter-preflight.yml'), 'utf8');
  assert.match(wf, /coload-headroom\.mjs[^\n]*\|\| HEADROOM=""/);
  assert.match(wf, /HEADROOM:-Co-load lines: not available\./);
});
