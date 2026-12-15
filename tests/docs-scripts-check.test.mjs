// Gates research/docs-scripts-check/check.mjs (#811), the standalone check that a README
// which lists npm scripts names every script. Each case builds a throwaway git repo, runs the
// real script as a subprocess, and asserts its exit code and the lines it prints: a listed
// README missing one script is flagged, a complete one is not, prose mentions are not a
// list, lifecycle scripts are skipped, and a repo without a README or package.json prints
// NOT EVALUABLE and never a pass.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'research', 'docs-scripts-check', 'check.mjs');

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};

// files: { 'README.md': text, 'package.json': object-or-string }
const repoWith = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-scripts-'));
  git(dir, 'init', '-q', '-b', 'main');
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof body === 'string' ? body : JSON.stringify(body));
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
};

const check = (dir, ...extra) => {
  const r = spawnSync(process.execPath, [SCRIPT, '--repo', dir, ...extra], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout };
};

const SCRIPTS = { build: 'node build.mjs', test: 'node --test', lint: 'eslint .', 'db:migrate': 'node migrate.mjs' };
const pkg = (extra = {}) => ({ name: 'x', scripts: { ...SCRIPTS, ...extra } });

test('a code-fence list missing one script is flagged by name', () => {
  const dir = repoWith({
    'README.md': '# x\n\n```sh\nnpm run build   # build\nnpm test        # tests\nnpm run lint    # lint\n```\n',
    'package.json': pkg(),
  });
  const { code, out } = check(dir);
  assert.equal(code, 1);
  assert.match(out, /^MISSING: db:migrate\t/m);
  assert.doesNotMatch(out, /^MISSING: (build|test|lint)\b/m);
});

test('a complete list is not flagged', () => {
  const dir = repoWith({
    'README.md': '# x\n\n```sh\nnpm run build\nnpm test\nnpm run lint\nnpm run db:migrate\n```\n',
    'package.json': pkg(),
  });
  const { code, out } = check(dir);
  assert.equal(code, 0);
  assert.match(out, /^RESULT: all 4 scripts documented/m);
});

test('a table of scripts is a list, and a bare backticked name leads a row', () => {
  const dir = repoWith({
    'README.md': '| Script | Does |\n|---|---|\n| `npm run build` | builds |\n| `lint` | lints |\n| `npm test` | tests |\n',
    'package.json': pkg(),
  });
  const { code, out } = check(dir);
  assert.equal(code, 1);
  assert.match(out, /^LIST: README\.md:\d+-\d+ table/m);
  assert.match(out, /^MISSING: db:migrate\t/m);
});

test('a bullet list of scripts is a list', () => {
  const dir = repoWith({
    'README.md': '- `npm run build`: builds\n- `npm test`: tests\n- `npm run lint`: lints\n',
    'package.json': pkg(),
  });
  const { code, out } = check(dir);
  assert.equal(code, 1);
  assert.match(out, /^LIST: README\.md:1-3 list/m);
});

test('scripts named only in running prose are not a list, even when many are named', () => {
  const dir = repoWith({
    'README.md': '# x\n\n- **Build**: `npm run build` makes it, then `npm test` checks it, and `npm run lint` tidies it.\n\nRun `npm run db:migrate` first.\n',
    'package.json': pkg(),
  });
  const { code, out } = check(dir);
  assert.equal(code, 0);
  assert.match(out, /^NO LIST:/m);
  assert.doesNotMatch(out, /MISSING/);
});

test('a mention of one or two scripts is not a list', () => {
  const dir = repoWith({
    'README.md': '```sh\nnpm run build\nnpm test\n```\n',
    'package.json': pkg(),
  });
  const { code, out } = check(dir);
  assert.equal(code, 0);
  assert.match(out, /^NO LIST:/m);
});

test('a script documented in prose elsewhere counts as documented', () => {
  const dir = repoWith({
    'README.md': '```sh\nnpm run build\nnpm test\nnpm run lint\n```\n\nSchema changes end with `npm run db:migrate`.\n',
    'package.json': pkg(),
  });
  const { code } = check(dir);
  assert.equal(code, 0);
});

test('lifecycle scripts and pre/post hooks of a real script are skipped', () => {
  const dir = repoWith({
    'README.md': '```sh\nnpm run build\nnpm test\nnpm run lint\nnpm run db:migrate\n```\n',
    'package.json': pkg({ prepare: 'husky', postinstall: 'x', prebuild: 'y', postbuild: 'z', pretest: 'w' }),
  });
  const { code, out } = check(dir);
  assert.equal(code, 0);
  assert.doesNotMatch(out, /MISSING/);
});

test('a pre-named script with no base script is not a hook and is expected', () => {
  const dir = repoWith({
    'README.md': '```sh\nnpm run build\nnpm test\nnpm run lint\nnpm run db:migrate\n```\n',
    'package.json': pkg({ preview: 'astro preview' }),
  });
  const { code, out } = check(dir);
  assert.equal(code, 1);
  assert.match(out, /^MISSING: preview\t/m);
});

test('no README prints NOT EVALUABLE and exits non-zero', () => {
  const dir = repoWith({ 'package.json': pkg() });
  const { code, out } = check(dir);
  assert.equal(code, 2);
  assert.match(out, /^NOT EVALUABLE: no README/m);
  assert.doesNotMatch(out, /RESULT|NO LIST/);
});

test('no package.json prints NOT EVALUABLE and exits non-zero', () => {
  const dir = repoWith({ 'README.md': '```sh\nnpm run build\n```\n' });
  const { code, out } = check(dir);
  assert.equal(code, 2);
  assert.match(out, /^NOT EVALUABLE: no readable package\.json/m);
});

test('a package.json with no scripts prints NOT EVALUABLE', () => {
  const dir = repoWith({ 'README.md': '# x\n', 'package.json': { name: 'x' } });
  const { code, out } = check(dir);
  assert.equal(code, 2);
  assert.match(out, /^NOT EVALUABLE/m);
});

test('--rev reads that commit, not the working tree', () => {
  const dir = repoWith({
    'README.md': '```sh\nnpm run build\nnpm test\nnpm run lint\nnpm run db:migrate\n```\n',
    'package.json': pkg(),
  });
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg({ extra: 'x' })));
  git(dir, 'commit', '-q', '-am', 'add extra script');
  assert.equal(check(dir, '--rev', 'HEAD~1').code, 0);
  const head = check(dir);
  assert.equal(head.code, 1);
  assert.match(head.out, /^MISSING: extra\t/m);
});

test('--history reports a script a commit added to a listed README as flagged, then fixed later', () => {
  const dir = repoWith({
    'README.md': '```sh\nnpm run build\nnpm test\nnpm run lint\nnpm run db:migrate\n```\n',
    'package.json': pkg(),
  });
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg({ extra: 'x' })));
  git(dir, 'commit', '-q', '-am', 'add extra script');
  writeFileSync(join(dir, 'README.md'), '```sh\nnpm run build\nnpm test\nnpm run lint\nnpm run db:migrate\nnpm run extra\n```\n');
  git(dir, 'commit', '-q', '-am', 'document extra');
  const { code, out } = check(dir, '--history');
  assert.equal(code, 0);
  assert.match(out, /\textra\tflagged-fixed-later\t4\/4\t1 commits later/);
  assert.match(out, /^SUMMARY: .*flagged-fixed-later=1 .*baseline-commits-skipped=1/m);
});
