// Proves the temp-directory sandbox (tests/tmp-sandbox.mjs) leaves nothing
// behind, so a test file that forgets to remove its mkdtemp directories cannot
// pile them up in the OS temp folder (#708). Each case runs a probe script that
// leaves a directory in its TMPDIR, ends one way, and asserts the private root
// it was given is empty afterwards. Then every test file must import the sandbox
// first, so a hand-run `node --test <file>` is covered too (#739), with a control
// that a file without the import is reported. The last two cases check the npm
// `test` script still preloads the sandbox and that this process is inside one.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SANDBOX = join(ROOT, 'tests', 'tmp-sandbox.mjs');

// The probe leaves one directory, and a file inside it, under its TMPDIR, then
// ends the way its first argument says. A planted leak that the sandbox must sweep.
const PROBE = `
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const left = mkdtempSync(join(tmpdir(), 'probe-leak-'));
writeFileSync(join(left, 'x'), 'x');
const how = process.argv[2];
if (how === 'throw') throw new Error('probe failed on purpose');
if (how === 'exit1') process.exit(1);
if (how === 'sigterm') { process.kill(process.pid, 'SIGTERM'); setTimeout(() => {}, 10000); }
`;

function probe(how, { preload = true } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'house-sandbox-probe-'));
  try {
    const root = join(work, 'root');
    const script = join(work, 'probe.mjs');
    writeFileSync(script, PROBE);
    mkdirSync(root);
    const args = [...(preload ? ['--import', SANDBOX] : []), script, how];
    const run = spawnSync(process.execPath, args, {
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: root },
    });
    return { run, left: readdirSync(root) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

test('the probe does leave a directory when the sandbox is not preloaded', () => {
  const { left } = probe('ok', { preload: false });
  assert.equal(left.length, 1, `expected the probe's own leak, saw ${JSON.stringify(left)}`);
});

const ENDS = { ok: [0, null], exit1: [1, null], throw: [1, null], sigterm: [null, 'SIGTERM'] };
for (const [how, [status, signal]] of Object.entries(ENDS)) {
  test(`the sandbox removes what a process leaves in TMPDIR (${how})`, () => {
    const { left, run } = probe(how);
    // The probe must end the way it was told, so a preload that failed to load cannot pass for a clean root.
    assert.equal(run.status, status, run.stderr);
    assert.equal(run.signal, signal, run.stderr);
    assert.deepEqual(left, [], `left behind: ${left.join(', ')}; stderr: ${run.stderr}`);
  });
}

// The shell suites are not node processes, so the sandbox does not reach them;
// each one that calls mktemp must remove what it makes from an EXIT trap.
const shellSuites = readdirSync(join(ROOT, 'tests'), { recursive: true })
  .filter((f) => f.endsWith('.sh'))
  .filter((f) => /\bmktemp\b/.test(readFileSync(join(ROOT, 'tests', f), 'utf8')));

test('the shell suites that call mktemp are found', () => {
  assert.ok(shellSuites.length >= 6, `found ${shellSuites.join(', ')}`);
});

for (const f of shellSuites) {
  test(`tests/${f} removes its mktemp directories from an EXIT trap`, () => {
    const src = readFileSync(join(ROOT, 'tests', f), 'utf8');
    assert.match(src, /^\s*trap\b[^\n]*\bEXIT\b/m);
    assert.match(src, /\brm -rf "\$(\{?)(TMP_ROOT|WORK|WORKDIR|_parts_dir)\b/);
  });
}

// A test file run by hand with `node --test <file>` gets the sandbox only from
// its own first import (#739): ES modules evaluate in source order, so a file's
// top-level mkdtemp and the helpers it imports see it only if it comes first.
// Leading comments and blank lines may sit above it.
function leadsWithSandbox(file, src) {
  const spec = relative(dirname(file), SANDBOX).split(sep).join('/');
  const body = src.replace(/^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, '');
  return body.startsWith(`import '${spec.startsWith('.') ? spec : `./${spec}`}';`);
}

const testFiles = readdirSync(join(ROOT, 'tests'), { recursive: true })
  .filter((f) => f.endsWith('.test.mjs'))
  .map((f) => join(ROOT, 'tests', f));

test('the test files are found', () => {
  assert.ok(testFiles.length >= 40, `found ${testFiles.length}`);
});

test('every test file imports the sandbox as its first import', () => {
  const lacking = testFiles.filter((f) => !leadsWithSandbox(f, readFileSync(f, 'utf8')));
  assert.deepEqual(lacking.map((f) => relative(ROOT, f)), [], 'add `import \'./tmp-sandbox.mjs\';` (`../` under tests/check) above every other import');
});

test('the first-import check reports a file that lacks the sandbox import or puts it second', () => {
  const file = join(ROOT, 'tests', 'check', 'x.test.mjs');
  const lead = "// header\n\n/* block */\n";
  assert.equal(leadsWithSandbox(file, `${lead}import '../tmp-sandbox.mjs';\nimport { test } from 'node:test';\n`), true);
  assert.equal(leadsWithSandbox(file, `${lead}import { test } from 'node:test';\n`), false);
  assert.equal(leadsWithSandbox(file, `${lead}import { test } from 'node:test';\nimport '../tmp-sandbox.mjs';\n`), false);
  assert.equal(leadsWithSandbox(file, `${lead}import './tmp-sandbox.mjs';\n`), false, 'wrong relative path for a file under tests/check');
});

test('the npm test script preloads the sandbox into every test process', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.test, /--import \.\/tests\/tmp-sandbox\.mjs /);
});

test('this test process runs inside a sandbox, however it was started', () => {
  assert.equal(process.env.TMPDIR, process.env.HOUSE_TEST_TMP);
  assert.equal(tmpdir(), process.env.HOUSE_TEST_TMP);
});

test('a commit from a sandboxed process starts no background git maintenance (#909)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'house-sandbox-git-'));
  const trace = join(dir, 'trace.json');
  const git = (...a) => {
    const run = spawnSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { encoding: 'utf8', env: { ...process.env, GIT_TRACE2_EVENT: trace } });
    assert.equal(run.status, 0, run.stderr);
  };
  git('-c', 'init.defaultBranch=trunk', 'init', '-q');
  git('commit', '-q', '-m', 'x', '--allow-empty');
  const seen = readFileSync(trace, 'utf8');
  assert.match(seen, /"commit"/, 'control: the trace records what git ran');
  assert.doesNotMatch(seen, /"maintenance"/);
});

// The shell suites get the same setting from tests/git-quiet.sh (#975).
const QUIET = join(ROOT, 'tests', 'git-quiet.sh');

for (const f of shellSuites) {
  test(`tests/${f} sources git-quiet.sh before it first runs mktemp`, () => {
    const src = readFileSync(join(ROOT, 'tests', f), 'utf8');
    const sourced = src.search(/^\. "\$(?:SCRIPT_DIR|REPO_ROOT)[^"\n]*git-quiet\.sh"/m);
    assert.ok(sourced >= 0, 'no line sources git-quiet.sh');
    assert.ok(sourced < src.search(/^[^#\n]*\$\(mktemp\b/m), 'sourced after the first mktemp');
  });
}

test('sourcing git-quiet.sh turns automatic maintenance off and keeps a list already set (#975)', () => {
  // Without this process's own injected config, which tmp-sandbox.mjs set and would answer for the file.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_CONFIG_(COUNT|KEY_|VALUE_)/.test(k)));
  const probed = { ...env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'house.probe', GIT_CONFIG_VALUE_0: 'kept' };
  const ask = (script) => spawnSync('bash', ['-c', `${script}git config --get maintenance.auto; git config --get house.probe`, 'sh', QUIET], { encoding: 'utf8', env: probed, cwd: tmpdir() });
  assert.equal(ask('').stdout, 'kept\n', 'control: nothing else turns it off here');
  const run = ask('set -u; . "$1"; ');
  assert.equal(run.stdout, 'false\nkept\n', run.stderr);
});
