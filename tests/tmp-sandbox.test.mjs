// Proves the temp-directory sandbox (tests/tmp-sandbox.mjs) leaves nothing
// behind, so a test file that forgets to remove its mkdtemp directories cannot
// pile them up in the OS temp folder (#708). Each case runs a probe script that
// leaves a directory in its TMPDIR, ends one way, and asserts the private root
// it was given is empty afterwards. The last two cases check the npm `test`
// script still preloads the sandbox and that this process is inside one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

test('the npm test script preloads the sandbox into every test process', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.test, /--import \.\/tests\/tmp-sandbox\.mjs /);
});

test('this test process runs inside a sandbox under npm test', { skip: !process.env.HOUSE_TEST_TMP && 'run by hand without the preload; use npm test' }, () => {
  assert.equal(process.env.TMPDIR, process.env.HOUSE_TEST_TMP);
  assert.equal(tmpdir(), process.env.HOUSE_TEST_TMP);
});
