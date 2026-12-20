// Gates research/rule-loads/scripts/aggregate.mjs on synthetic findings (#810): parts of one session
// count once, a session missing a checklist id stops the run, the path-scoped table splits by what
// the session had of the rule body, and --compare lines up two findings folders. Each case runs the
// real script as a subprocess on JSON Lines written under a throwaway folder. No real transcript or
// finding is used.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'research', 'rule-loads', 'scripts', 'aggregate.mjs');
const IDS = ['O1', 'O2', 'O3', 'O4a', 'O4b', 'O5', 'O6a', 'O6b', 'G1', 'G2', 'G3', 'G4', 'D1', 'D2', 'E1', 'E2', 'E3', 'S1', 'C1', 'R1'];
const LEGACY_IDS = ['O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'G1', 'G2', 'G3', 'G4', 'D1', 'D2', 'E1', 'E2', 'E3', 'S1', 'C1', 'R1'];

const row = (session, id, verdict = 'followed', extra = {}) => ({
  kind: 'check', session, id, verdict, lines: '00001', rule_in_context: /^[GDESC]/.test(id) ? 'headings-only' : 'always', evidence: `${session} ${id}`, ...extra,
});
// One row per id, all followed, with per-id overrides; `without` drops ids.
const full = (session, over = {}, ids = IDS, without = []) => ids.filter((id) => !without.includes(id)).map((id) => row(session, id, over[id] ?? 'followed'));

const folder = () => mkdtempSync(join(tmpdir(), 'rule-loads-agg-'));
const writeFindings = (dir, rows, name = 'batch1.jsonl') => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), rows.map((r) => JSON.stringify(r)).join('\n'));
  return dir;
};
// <out>/findings/ is where aggregate looks.
const outWith = (rows) => {
  const out = folder();
  writeFindings(join(out, 'findings'), rows);
  return out;
};
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

test('with no arguments the script exits non-zero and prints usage', () => {
  const r = run();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Missing: --out/);
  assert.match(r.stderr, /--compare/);
});

test('two parts of one session count once, and the worst verdict wins with its own evidence', () => {
  const rows = [
    ...full('proj__aaaa1111.part1'),
    ...full('proj__aaaa1111.part2', { O5: 'missed', E1: 'partly' }),
    ...full('proj__bbbb2222'),
  ];
  rows.find((r) => r.session.endsWith('part2') && r.id === 'O5').evidence = 'merged on a red check';
  const r = run('--out', outWith(rows), '--detail');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /sessions: 2 /);
  assert.match(r.stdout, /^O5 +1 +0 +1 +0 +0 +50% of 2/m);
  assert.match(r.stdout, /^O1 +2 +0 +0 +0 +0 +100% of 2/m);
  assert.match(r.stdout, /O5 missed .*proj__aaaa1111 .*merged on a red check/);
});

test('rows of one id repeated within a session combine, and R1 lists each instruction under --detail', () => {
  const rows = [
    ...full('s1', {}, IDS, ['R1']),
    row('s1', 'R1', 'followed', { instruction: 'show the diff first' }),
    row('s1', 'R1', 'partly', { instruction: 'no em dashes' }),
  ];
  const r = run('--out', outWith(rows), '--detail');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^R1 +0 +1 +0 +0 +0 +0% of 1/m);
  assert.match(r.stdout, /show the diff first/);
  assert.match(r.stdout, /no em dashes/);
});

test('a session missing an expected id exits non-zero and names the session and the id', () => {
  const rows = [...full('s1'), ...full('s2', {}, IDS, ['O6b', 'D2'])];
  const r = run('--out', outWith(rows));
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /s2/);
  assert.match(r.stderr, /O6b/);
  assert.match(r.stderr, /D2/);
  assert.doesNotMatch(r.stderr, /s1:/);
});

test('--legacy tallies the 18-id findings, and the new ids reject them', () => {
  const out = outWith(full('s1', { O4: 'partly' }, LEGACY_IDS));
  const legacy = run('--out', out, '--legacy');
  assert.equal(legacy.status, 0, legacy.stderr);
  assert.match(legacy.stdout, /^O4 +0 +1 +0 +0 +0 +0% of 1/m);
  const current = run('--out', out);
  assert.notEqual(current.status, 0);
  assert.match(current.stderr, /O4a/);
});

test('the path-scoped table splits followed/applicable by whether the body came first', () => {
  const rows = [
    ...full('s1', {}, IDS, ['E1']), row('s1', 'E1', 'followed', { rule_in_context: 'loaded-before' }),
    ...full('s2', {}, IDS, ['E1']), row('s2', 'E1', 'missed', { rule_in_context: 'headings-only' }),
    ...full('s3', {}, IDS, ['E1']), row('s3', 'E1', 'followed', { rule_in_context: 'shown-before' }),
  ];
  const r = run('--out', outWith(rows));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^E1 +2\/2 +0\/1/m);
  assert.match(r.stdout, /^G1 +0\/0 +3\/3/m);
});

test('--compare pairs two folders after combining, rolls a legacy side up, and lists each disagreement', () => {
  const a = writeFindings(join(folder(), 'a'), [
    ...full('s1', { O4a: 'followed', O4b: 'missed', E1: 'followed' }),
    ...full('s2', { O5: 'missed' }),
  ]);
  const b = writeFindings(join(folder(), 'b'), [
    ...full('s1', { O4: 'followed', E1: 'missed' }, LEGACY_IDS),
    ...full('s2', { O5: 'missed' }, LEGACY_IDS),
  ]);
  const r = run('--compare', a, b);
  assert.equal(r.status, 0, r.stderr);
  // O4: A rolls up to missed (worst of followed, missed), B says followed.
  assert.match(r.stdout, /^O4 +2 +1 +1/m);
  assert.match(r.stdout, /^E1 +2 +1 +1/m);
  assert.match(r.stdout, /^O5 +2 +2 +0/m);
  assert.match(r.stdout, /^O4 s1 A=missed B=followed$/m);
  assert.match(r.stdout, /^E1 s1 A=followed B=missed$/m);
  assert.doesNotMatch(r.stdout, /^O5 s2 /m);
});

test('--compare also validates each folder', () => {
  const a = writeFindings(join(folder(), 'a'), full('s1'));
  const b = writeFindings(join(folder(), 'b'), full('s1', {}, IDS, ['S1']));
  const r = run('--compare', a, b);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /S1/);
});
