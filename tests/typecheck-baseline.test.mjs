// Black-box tests for the engineering module's typecheck-baseline.mjs, the
// script a repo that opted into modules.engineering.config.typecheckJs runs as
// its `typecheck` package script. Each case builds its own throwaway repo and
// runs the shipped script as a subprocess, pointing --tsc at this repo's own
// pinned TypeScript, so tsc's real output is what gets parsed.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'plugins/house/modules/engineering/files/typecheck-baseline.mjs');
const TSC = join(ROOT, 'node_modules/.bin/tsc');

const CLEANUP_DIRS = [];
after(() => {
  for (const d of CLEANUP_DIRS) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

// A plain checkJs config, the shape the scaffold writes, minus the comment.
const PROJECT = JSON.stringify({
  compilerOptions: { noEmit: true, allowJs: true, checkJs: true, target: 'es2023', module: 'nodenext', moduleResolution: 'nodenext', skipLibCheck: true },
  include: ['**/*.mjs'],
}, null, 2);

// One TS2339 (a property that does not exist on a number) per call.
const bad = (n) => Array.from({ length: n }, (_, i) => `export const v${i} = (1).nope${i};\n`).join('');

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'house-tcb-'));
  CLEANUP_DIRS.push(dir);
  for (const [p, body] of Object.entries({ 'tsconfig.checkjs.json': PROJECT, ...files })) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
}

function runScript(dir, args = []) {
  const r = spawnSync(process.execPath, [SCRIPT, '--tsc', TSC, ...args], { cwd: dir, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test('typecheck-baseline: a new error in a file with no baseline exits 1 and names the file and the error', () => {
  const dir = repo({ 'src/a.mjs': bad(1), 'src/ok.mjs': 'export const x = 1;\n' });
  const r = runScript(dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^src\/a\.mjs: 1 error\(s\), baseline 0$/m, 'the header gives count and baseline');
  assert.match(r.out, /error TS2339/, 'the error itself is printed');
  assert.doesNotMatch(r.out, /src\/ok\.mjs/);
});

test('typecheck-baseline: the same error covered by the baseline exits 0 and is not printed', () => {
  const dir = repo({ 'src/a.mjs': bad(1), '.house/typecheck-baseline.tsv': '# header\n1\tsrc/a.mjs\n' });
  const r = runScript(dir);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /TS2339/, 'an error within the baseline is not printed');
  assert.match(r.out, /1 baselined error\(s\) in 1 file\(s\)/);
});

test('typecheck-baseline: one error above a file\'s baseline exits 1', () => {
  const dir = repo({ 'src/a.mjs': bad(3), '.house/typecheck-baseline.tsv': '2\tsrc/a.mjs\n' });
  const r = runScript(dir);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^src\/a\.mjs: 3 error\(s\), baseline 2$/m);
});

test('typecheck-baseline: a missing tsc exits 2, never a pass', () => {
  const dir = repo({ 'src/a.mjs': 'export const x = 1;\n' });
  const r = spawnSync(process.execPath, [SCRIPT, '--tsc', join(dir, 'no-such-tsc')], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /tsc not found/);
  assert.match(r.stderr, /Nothing was checked/);
});

test('typecheck-baseline: a missing project file exits 2', () => {
  const dir = repo({ 'src/a.mjs': 'export const x = 1;\n' });
  const r = runScript(dir, ['--project', 'missing.json']);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /project file missing\.json not found/);
});

test('typecheck-baseline: a config error with no file (no inputs) exits 2', () => {
  const dir = repo({ 'tsconfig.checkjs.json': JSON.stringify({ compilerOptions: { noEmit: true, allowJs: true, checkJs: true }, include: ['nothing/**/*.mjs'] }) });
  const r = runScript(dir);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /configuration error/);
  assert.match(r.out, /TS18003/);
});

test('typecheck-baseline: an error located in the project file itself exits 2', () => {
  const dir = repo({
    'src/a.mjs': 'export const x = 1;\n',
    'tsconfig.checkjs.json': JSON.stringify({ compilerOptions: { noEmit: true, allowJs: true, checkJs: true, notAnOption: true }, include: ['**/*.mjs'] }),
  });
  const r = runScript(dir);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /configuration error/);
});

test('typecheck-baseline: --init writes the baseline, and refuses when one exists', () => {
  const dir = repo({ 'src/b.mjs': bad(2), 'src/a.mjs': bad(1) });
  const first = runScript(dir, ['--init']);
  assert.equal(first.code, 0, first.out);
  const body = readFileSync(join(dir, '.house/typecheck-baseline.tsv'), 'utf8');
  assert.deepEqual(body.split('\n').filter((l) => l && !l.startsWith('#')), ['1\tsrc/a.mjs', '2\tsrc/b.mjs'], 'sorted by path, one count per file');
  const again = runScript(dir, ['--init']);
  assert.equal(again.code, 2, again.out);
  assert.match(again.out, /already exists/);
  assert.equal(readFileSync(join(dir, '.house/typecheck-baseline.tsv'), 'utf8'), body, 'the refused --init left the file alone');
});

test('typecheck-baseline: a plain run under the baseline says --update can tighten it', () => {
  const dir = repo({ 'src/a.mjs': bad(1), '.house/typecheck-baseline.tsv': '3\tsrc/a.mjs\n' });
  const r = runScript(dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /--update/);
  assert.equal(readFileSync(join(dir, '.house/typecheck-baseline.tsv'), 'utf8'), '3\tsrc/a.mjs\n', 'a plain run never writes');
});

test('typecheck-baseline: --update lowers a count and drops a gone file, but does not absorb a new error', () => {
  const dir = repo({
    'src/a.mjs': bad(1),
    'src/new.mjs': bad(1),
    '.house/typecheck-baseline.tsv': '3\tsrc/a.mjs\n4\tsrc/gone.mjs\n',
  });
  const r = runScript(dir, ['--update']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^src\/new\.mjs: 1 error\(s\), baseline 0$/m);
  const rows = readFileSync(join(dir, '.house/typecheck-baseline.tsv'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  assert.deepEqual(rows, ['1\tsrc/a.mjs'], 'lowered to the current count, the gone file dropped, the new file not added');
});

test('typecheck-baseline: --update with no baseline file writes nothing', () => {
  const dir = repo({ 'src/a.mjs': 'export const x = 1;\n' });
  const r = runScript(dir, ['--update']);
  assert.equal(r.code, 0, r.out);
  assert.ok(!existsSync(join(dir, '.house/typecheck-baseline.tsv')));
});

test('typecheck-baseline: an unknown flag prints usage and exits 2 before running tsc', () => {
  const dir = repo({});
  const r = runScript(dir, ['--frobnicate']);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /usage:/);
});

test('typecheck-baseline: under the scaffolded config a .mjs importing a .ts file raises no TS5097', () => {
  const dir = repo({
    'tsconfig.checkjs.json': readFileSync(join(ROOT, 'plugins/house/templates/tsconfig.checkjs.json'), 'utf8'),
    'src/util.ts': 'export const n: number = 1;\n',
    'src/main.mjs': "import { n } from './util.ts';\nexport const m = n + 1;\n",
  });
  const r = runScript(dir);
  assert.doesNotMatch(r.out, /TS5097/);
  assert.equal(r.code, 0, r.out);
});

test('typecheck-baseline: under the scaffolded config test files are out of scope and a lib file is not', () => {
  const template = readFileSync(join(ROOT, 'plugins/house/templates/tsconfig.checkjs.json'), 'utf8');
  const tests = { 'tests/thing.test.mjs': bad(1), 'lib/x.test.mjs': bad(1) };
  const quiet = runScript(repo({ 'tsconfig.checkjs.json': template, ...tests, 'lib/x.mjs': 'export const x = 1;\n' }));
  assert.equal(quiet.code, 0, quiet.out);
  const loud = runScript(repo({ 'tsconfig.checkjs.json': template, ...tests, 'lib/x.mjs': bad(1) }));
  assert.equal(loud.code, 1, loud.out);
  assert.match(loud.out, /^lib\/x\.mjs: 1 error\(s\)/m);
  assert.doesNotMatch(loud.out, /\.test\.mjs/);
});

test('typecheck-baseline: a config error located in an extended tsconfig exits 2, on a plain run and under --init', () => {
  const dir = repo({
    'src/a.mjs': 'export const x = 1;\n',
    'src/b.mjs': bad(1),
    'tsconfig.base.json': JSON.stringify({ compilerOptions: { checkJS: true } }),
    'tsconfig.checkjs.json': JSON.stringify({ extends: './tsconfig.base.json', compilerOptions: { allowJs: true, noEmit: true }, include: ['**/*.mjs'] }),
  });
  const plain = runScript(dir);
  assert.equal(plain.code, 2, plain.out);
  assert.match(plain.out, /configuration error/);
  assert.match(plain.out, /tsconfig\.base\.json/);
  const init = runScript(dir, ['--init']);
  assert.equal(init.code, 2, init.out);
  assert.ok(!existsSync(join(dir, '.house/typecheck-baseline.tsv')), 'no baseline written from a run that checked nothing');
});

test('typecheck-baseline: tsc killed by a signal after errors within the baseline exits 2', () => {
  const dir = repo({ '.house/typecheck-baseline.tsv': '1\tsrc/a.mjs\n' });
  const fake = join(dir, 'fake-tsc.mjs');
  writeFileSync(fake, [
    '#!/usr/bin/env node',
    "import { writeSync } from 'node:fs';",
    "writeSync(1, \"src/a.mjs(1,20): error TS2339: Property 'nope0' does not exist on type 'number'.\\n\");",
    "process.kill(process.pid, 'SIGKILL');",
    '',
  ].join('\n'));
  chmodSync(fake, 0o755);
  const r = spawnSync(process.execPath, [SCRIPT, '--tsc', fake], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /SIGKILL/);
});
