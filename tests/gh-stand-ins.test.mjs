// Tests for scripts/gh-stand-ins.mjs: the CLI on throwaway adopter repos (a
// committed tree, then an uncommitted "render" on top, as preflight leaves it),
// and a text check on how the workflow calls it (the workflow cannot run in a
// test).

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts', 'gh-stand-ins.mjs');

const GUARD = 'scripts/house/deploy-guards.mjs';
const HOOK = '.githooks/pre-push';
const CALLS_GH = "execFileSync('gh', ['api', path]);\n";
const PLANTED = 'tests/private-billing-export.test.mjs';
const PATH_STAND_IN = "writeFileSync(join(dir, 'gh'), script, { mode: 0o755 });\n";

const header = (v) => `<!-- house-managed v${v} module=m DO NOT EDIT -->\n`;

function put(repo, files) {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), body);
  }
}

// `before` is committed; `after` is written on top and marked intent-to-add.
function run(before, after, managed = [GUARD, HOOK]) {
  const repo = mkdtempSync(join(tmpdir(), 'gh-stand-ins-'));
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  git('init', '-q', '-b', 'work');
  put(repo, { '.house/lock.json': JSON.stringify({ files: managed.map((path) => ({ path })) }), ...before });
  git('add', '-A');
  git('config', 'user.name', 't');
  git('config', 'user.email', 't@example.com');
  git('commit', '-q', '-m', 'base');
  put(repo, after);
  git('add', '-N', '-A');
  const r = spawnSync('node', [SCRIPT, repo], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return r.stdout.trimEnd();
}

const before = (extra = {}) => ({ [GUARD]: CALLS_GH, [PLANTED]: PATH_STAND_IN, ...extra });
const changed = { [GUARD]: `${CALLS_GH}// more\n` };
const FIRES = `gh stand-ins: the render changes ${GUARD}, which calls gh, and 1 test file here looks like it stands in for gh.`;

test('fires on a changed gh-calling script plus a stand-in, naming no adopter file', () => {
  const out = run(before(), changed);
  assert.equal(out, FIRES);
  assert.doesNotMatch(out, /private|billing/);
});

test('a new vendored script that calls gh counts as changed', () => {
  assert.equal(run({ [PLANTED]: PATH_STAND_IN }, { [GUARD]: CALLS_GH }), FIRES);
});

test('a changed shell hook that runs gh fires', () => {
  const out = run(before({ [HOOK]: '#!/bin/sh\n' }), { [HOOK]: '#!/bin/sh\ngh pr list\n' });
  assert.match(out, /changes \.githooks\/pre-push, which calls gh/);
});

test('the other stand-in shapes are seen', () => {
  const shapes = {
    'src/api.spec.ts': "import cp from 'node:child_process';\nvi.mock('node:child_process');\nexpect(cp).toHaveBeenCalledWith('gh', []);\n",
    'tests/run.sh': 'cat > "$BIN/gh" <<\'X\'\nexit 0\nX\n',
    'tests/fake.bats': 'gh() { echo ok; }\n',
    'tests/helper.test.ts': "fakeBin(\n  'gh',\n  `process.exit(1)`,\n);\n",
    'tests/fixtures/bin/gh': '#!/bin/sh\n',
  };
  for (const [path, body] of Object.entries(shapes)) {
    assert.equal(run({ [GUARD]: CALLS_GH, [path]: body }, changed), FIRES, path);
  }
});

test('silent when only the managed header line changed', () => {
  assert.equal(run(before({ [GUARD]: header('1.0.0') + CALLS_GH }), { [GUARD]: header('1.1.0') + CALLS_GH }), '');
});

test('silent when the changed script does not call gh', () => {
  const body = "// run `gh api` by hand\nconst parts = ['gh', 'p_'];\n";
  assert.equal(run(before({ [GUARD]: body }), { [GUARD]: `${body}x();\n` }), '');
});

test('silent when the changed file is not one the lock records', () => {
  assert.equal(run(before(), changed, []), '');
});

test('silent with no stand-in, and vendored or installed trees are not counted', () => {
  const out = run({
    [GUARD]: CALLS_GH,
    'tests/plain.test.mjs': "test('gh', () => {});\nspawnSync('gh', ['--version']);\n",
    'scripts/house/tests/a.test.mjs': PATH_STAND_IN,
    '.house/tests/a.test.mjs': PATH_STAND_IN,
    'node_modules/p/tests/a.test.mjs': PATH_STAND_IN,
    'src/not-a-test.mjs': PATH_STAND_IN,
  }, changed);
  assert.equal(out, '');
});

test('a git failure reads as could not check, never as none', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-stand-ins-nogit-'));
  put(dir, { '.house/lock.json': '{"files":[]}', [PLANTED]: PATH_STAND_IN });
  const r = spawnSync('node', [SCRIPT, dir], { encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(dir) } });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trimEnd(), 'gh stand-ins: could not check.');
  assert.equal(r.stderr, '');
});

test('an unreadable lock reads as could not check', () => {
  assert.equal(run(before({ '.house/lock.json': 'not json' }), changed), 'gh stand-ins: could not check.');
});

test('adopter-preflight warns, adds the summary line, and never fails on it', () => {
  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'adopter-preflight.yml'), 'utf8');
  assert.match(wf, /gh-stand-ins\.mjs \. 2>\/dev\/null\) \|\| STANDINS="gh stand-ins: could not check\."/);
  assert.match(wf, /echo "::warning::\$\{REPO\}: \$\{STANDINS\}"/);
  assert.match(wf, /echo "\$STANDINS"/);
});
