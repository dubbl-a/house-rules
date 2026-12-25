import '../tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sandbox, run, CHECK_SRC, houseJson } from './helpers.mjs';

test('cli: drift can run with defaults when house.json is absent (no exit-2)', () => {
  const dir = sandbox({ 'README.md': '# Hello\n' });
  const { code } = run(dir, ['--only=drift']);
  assert.equal(code, 0);
});

test('cli: tamper/manifest/coload exit 2 when house.json is missing and any of them is requested', () => {
  const dir = sandbox({ 'README.md': '# Hello\n' });
  for (const only of ['tamper', 'manifest', 'coload']) {
    const { code } = run(dir, [`--only=${only}`]);
    assert.equal(code, 2, `--only=${only} should exit 2`);
  }
});

test('cli: a mixed --only where one family needs house.json still exits 2 overall, others still run', () => {
  const dir = sandbox({ 'CLAUDE.md': '# Repo\n\nTODO: fix this.\n' });
  const { code, out } = run(dir, ['--only=todo,manifest']);
  assert.equal(code, 2); // unusable house.json dominates
  assert.match(out, /\[todo\]/); // todo still ran and reported its finding
  assert.match(out, /skipped: house\.json unusable/);
});

test('cli: default (no --only) runs every family', () => {
  const dir = sandbox({ 'CLAUDE.md': '# Repo\n\nTODO: fix this.\n', 'house.json': houseJson() });
  const { out } = run(dir, ['--json']);
  const j = JSON.parse(out.match(/\{[\s\S]*\}/)[0]);
  assert.ok(j.findings.some((f) => f.family === 'todo'));
});

test('cli: --only limits to the named families only', () => {
  const dir = sandbox({ 'CLAUDE.md': '# Repo\n\nTODO: fix this.\n', 'house.json': houseJson() });
  const { json } = run(dir, ['--only=drift', '--json']);
  assert.ok(!json.findings.some((f) => f.family === 'todo'));
});

// #1003: a run that would check less than the caller asked for must not pass.
const todoRepo = () => sandbox({ 'CLAUDE.md': '# Repo\n\nTODO: fix this.\n', 'house.json': houseJson() });
function refused(args, named) {
  const { code, out } = run(todoRepo(), args);
  assert.equal(code, 2, out);
  assert.match(out, named);
  assert.doesNotMatch(out, /Summary:|\[todo\]/, 'no family ran');
  return out;
}

test('cli: an unknown --only family exits 2 and lists the families', () => {
  const out = refused(['--only=bogus'], /unknown --only family: bogus/);
  assert.match(out, /Families: drift, todo, tamper, /);
});

test('cli: an unknown --only family beside a valid one exits 2 and runs neither', () => {
  refused(['--only=todo,bogus'], /unknown --only family: bogus/);
  refused(['--only', 'bogus', '--only=todo'], /unknown --only family: bogus/);
});

test('cli: an unknown flag exits 2 and lists the flags', () => {
  const out = refused(['--onyl=todo'], /unknown flag: --onyl=todo/);
  assert.match(out, /Flags: --only=<families>, --json, --repo <path>, .*--accept-lengths, --help/);
});

test('cli: a stray positional argument exits 2', () => {
  refused(['todo'], /unexpected argument: todo/);
});

test('cli: an --only that names no family exits 2', () => {
  for (const args of [['--only='], ['--only=,'], ['--only']]) refused(args, /--only names no family/);
});

test('cli: --repo with no value exits 2', () => {
  for (const args of [['--repo'], ['--repo='], ['--repo', '--json']]) refused(args, /--repo needs a path/);
});

test('cli: --coload-floor with no number exits 2 and leaves the next flag to be read', () => {
  for (const args of [['--coload-floor'], ['--coload-floor='], ['--coload-floor=abc'], ['--coload-floor', 'abc'], ['--coload-floor', '--json']]) {
    refused(args, /--coload-floor needs a non-negative integer/);
  }
  refused(['--coload-floor', '--onyl'], /unknown flag: --onyl/);
});

test('cli: repeated --only flags add up, and a repeated name runs once', () => {
  const { code, out } = run(todoRepo(), ['--only=todo', '--only=todo', '--only', 'drift']);
  assert.equal(code, 1, out);
  assert.match(out, /\[todo\]/);
  assert.match(out, /Summary: 1 finding\(s\)/);
});

test('cli: --help prints the usage and runs no family', () => {
  const { code, out } = run(todoRepo(), ['--help']);
  assert.equal(code, 0, out);
  assert.match(out, /^usage: node check\.mjs /);
  assert.match(out, /Families: drift, todo, /);
  assert.doesNotMatch(out, /Summary:|\[todo\]/);
});

test('cli: --accept-lengths is still accepted', () => {
  const { code, out } = run(todoRepo(), ['--accept-lengths', '--only=todo']);
  assert.equal(code, 1, out);
  assert.match(out, /\[todo\]/);
});

test('cli: --json emits {findings, warnings, scannedDocs, coloadWorst}', () => {
  const dir = sandbox({ 'README.md': '# Hello\n', 'house.json': houseJson() });
  const { json } = run(dir, ['--json']);
  assert.ok(json);
  assert.ok('findings' in json);
  assert.ok('warnings' in json);
  assert.ok('scannedDocs' in json);
  assert.ok('coloadWorst' in json);
});

test('cli: a failing run ends with the three remediations, a clean run does not', () => {
  // Both directions: a report that names no remedy teaches nothing, and a
  // clean report that names remedies is noise on every green run.
  const dirty = sandbox({ 'README.md': 'See `src/missing.ts`.\n', 'src/real.ts': 'export const x = 1;\n' });
  const bad = run(dirty, ['--only=drift']);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /Fix a finding one of three ways:/);
  assert.match(bad.out, /change the document/);
  assert.match(bad.out, /change the code/);
  assert.match(bad.out, /record the exception with its reason/);

  const clean = sandbox({ 'README.md': '# Hello\n' });
  const good = run(clean, ['--only=drift']);
  assert.equal(good.code, 0, good.out);
  assert.doesNotMatch(good.out, /Fix a finding one of three ways:/);
});

test('cli: --repo works from a different cwd than the target repo', () => {
  const dir = sandbox({ 'README.md': '# Hello\n' });
  // cwd is the house package repo itself -- a different git repo entirely
  // from the sandbox -- proving --repo overrides cwd-based resolution.
  const houseRepoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const out = execFileSync('node', [CHECK_SRC, '--repo', dir, '--only=drift'], {
    encoding: 'utf8',
    cwd: houseRepoRoot,
  });
  assert.match(out, /0 finding/);
});
