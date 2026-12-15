// Tests for the vendored testing module file under plugins/house/modules/
// (testing/gate-slot.mjs), the machine-wide slot gate a consuming repo gets at
// scripts/house/gate-slot.mjs. Tested at its files/ source path, as the other
// module-files-<module> tests do; tests/verify-suites.test.mjs drives this
// repo's own vendored copy through `npm run verify`'s runner.
//
// The race runs real parallel threads (tests/gate-slot-worker.mjs) against one
// stale slot, since two processes both judging a slot stale and both ending up
// holding it is the failure (#710). The command form runs as a subprocess with
// its own slot directory (HOUSE_GATE_SLOT_DIR) under a temp dir, so no test
// touches the machine's real slots.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { ROOT, mktemp } from './module-files-helpers.mjs';
import { releaseSlot, slotPath, takeSlot } from '../plugins/house/modules/testing/files/gate-slot.mjs';

const GATE = join(ROOT, 'plugins/house/modules/testing/files/gate-slot.mjs');
const WORKERS = 16;
const ROUNDS = 8;
const WORKER = new URL('./gate-slot-worker.mjs', import.meta.url);

// ===========================================================================
// gate-slot.mjs as a module: takeover under a race, and the release pid check
// ===========================================================================

// One round: WORKERS threads reach one planted stale slot at the same instant.
async function race(dir) {
  const startAt = Date.now() + 150;
  return Promise.all(Array.from({ length: WORKERS }, () => new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { workerData: { dir, startAt, holdMs: 40 } });
    w.once('message', resolve);
    w.once('error', reject);
  })));
}

// Runs ROUNDS rounds, each on a fresh stale slot made by `plant`, and checks no two holds overlapped.
async function raceRounds(plant) {
  const root = mktemp('gate-slot-race-');
  for (let round = 0; round < ROUNDS; round++) {
    const dir = join(root, `round-${round}`);
    mkdirSync(dir);
    plant(slotPath(dir, 1));
    const results = await race(dir);
    assert.deepEqual(results.filter((r) => r.error), [], `round ${round}: no worker threw`);
    const holds = results.filter((r) => r.won).sort((a, b) => a.start - b.start);
    assert.ok(holds.length >= 1, `round ${round}: someone took the stale slot`);
    for (let i = 1; i < holds.length; i++) {
      assert.ok(holds[i].start >= holds[i - 1].end, `round ${round}: holds ${i - 1} and ${i} overlapped (${JSON.stringify([holds[i - 1], holds[i]])})`);
    }
  }
}

test('gate-slot: racing for a slot left by a dead pid never gives it to two holders', () => {
  const dead = spawnSync('node', ['-e', '']).pid;
  return raceRounds((slot) => { mkdirSync(slot); writeFileSync(join(slot, 'pid'), String(dead)); });
});

test('gate-slot: racing for a slot with no pid file never gives it to two holders', () => raceRounds((slot) => {
  mkdirSync(slot);
  const old = (Date.now() - 3600000) / 1000;
  utimesSync(slot, old, old);
}));

test('gate-slot: release removes only a slot that records this pid', () => {
  const dir = mktemp('gate-slot-release-');
  const slot = slotPath(dir, 1);
  assert.equal(takeSlot(dir, 1, 4242), 1);
  releaseSlot(slot, 4343);
  assert.ok(existsSync(slot), 'a slot recording another pid is left alone');
  releaseSlot(slot, 4242);
  assert.ok(!existsSync(slot), 'a slot recording the releaser is removed');
});

test('gate-slot: importing it runs nothing', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(GATE)}); console.log('imported')`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'imported\n');
  assert.equal(r.stderr, '');
});

// ===========================================================================
// gate-slot.mjs as a command: node gate-slot.mjs -- <command> [args...]
// ===========================================================================

const gateEnv = (dir, extra = {}) => ({
  ...process.env,
  HOUSE_GATE_SLOTS: '1',
  HOUSE_GATE_SLOT_DIR: join(dir, 'slots'),
  HOUSE_GATE_POLL_MS: '100',
  HOUSE_GATE_WAIT_S: '60',
  ...extra,
});
const gate = (dir, args, extra) => spawnSync(process.execPath, [GATE, ...args], { encoding: 'utf8', timeout: 60000, env: gateEnv(dir, extra) });
const listing = (dir) => readdirSync(join(dir, 'slots'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (cond, ms = 20000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (cond()) return true;
  return false;
};
// Starts the gate without waiting for it; err() is its stderr so far. The gate leads its own
// process group, so when test context `t` aborts (its timeout passed) the gate and its command
// are killed together; a test parked on `done` then ends, since no live process holds its pipes.
// Signals a test sends itself go to the gate alone (child.kill), not to the group.
function start(dir, args, extra, t) {
  const child = spawn(process.execPath, [GATE, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: gateEnv(dir, extra), detached: true });
  t?.signal.addEventListener('abort', () => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone (ESRCH), or a zombie group (EPERM on macOS) */ }
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { err += c; });
  const done = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal, out, err })));
  return { child, done, err: () => err };
}

test('gate-slot: runs the command with its output, holds a slot while it runs, and releases it', () => {
  const dir = mktemp('gate-slot-cmd-');
  const r = gate(dir, ['--', process.execPath, '-e', `console.log(JSON.stringify(require('fs').readdirSync(${JSON.stringify(join(dir, 'slots'))})))`]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '["slot-1"]\n', 'the command ran inside a held slot');
  assert.deepEqual(listing(dir), []);
});

test('gate-slot: passes the command\'s exit code through and releases the slot after a failure', () => {
  const dir = mktemp('gate-slot-cmd-');
  const r = gate(dir, ['--', 'sh', '-c', 'exit 7']);
  assert.equal(r.status, 7);
  assert.deepEqual(listing(dir), []);
});

test('gate-slot: a command killed by a signal exits 128 plus the signal number', () => {
  const dir = mktemp('gate-slot-cmd-');
  const r = gate(dir, ['--', 'sh', '-c', 'kill -KILL $$']);
  assert.equal(r.status, 137);
  assert.deepEqual(listing(dir), []);
});

test('gate-slot: a command that cannot start exits 127 and releases the slot', () => {
  const dir = mktemp('gate-slot-cmd-');
  const r = gate(dir, ['--', join(dir, 'no-such-command')]);
  assert.equal(r.status, 127);
  assert.match(r.stderr, /gate-slot: /);
  assert.deepEqual(listing(dir), []);
});

// A test that waits on a child has a timeout, and passes its context to start(), so a broken gate
// fails the test and its abort kills the gate's process group, letting the run end instead of hang.
const WAITS = { timeout: 15000 };

test('gate-slot: SIGTERM reaches the command and the slot is released', WAITS, async (t) => {
  const dir = mktemp('gate-slot-cmd-');
  const got = join(dir, 'got-term');
  const code = `process.on('SIGTERM', () => { require('fs').writeFileSync(${JSON.stringify(got)}, ''); process.exit(0); }); setInterval(() => {}, 1000)`;
  const run = start(dir, ['--', process.execPath, '-e', code], undefined, t);
  try {
    assert.ok(await waitFor(() => existsSync(join(dir, 'slots', 'slot-1', 'pid'))), 'the gate took its slot');
    await sleep(300);
    run.child.kill('SIGTERM');
    const r = await run.done;
    assert.ok(existsSync(got), 'the command received SIGTERM');
    assert.equal(r.code, 0, 'the gate exits with the command\'s own code');
    assert.deepEqual(listing(dir), []);
  } finally {
    run.child.kill('SIGKILL');
  }
});

test('gate-slot: with no command, or an unknown argument, prints usage and exits 2', () => {
  const dir = mktemp('gate-slot-cmd-');
  for (const args of [[], ['--'], ['node', '--version']]) {
    const r = gate(dir, args);
    assert.equal(r.status, 2, `args ${JSON.stringify(args)}`);
    assert.match(r.stderr, /usage: node scripts\/house\/gate-slot\.mjs -- <command>/);
  }
  assert.ok(!existsSync(join(dir, 'slots')), 'no slot directory was made');
});

// Negative control for the waiting test: with the gate off the command starts at once, so the
// "did not start" check below can tell a waiting gate from one that never runs the command.
test('gate-slot: with the one slot held, the command waits, says so, and runs once the slot frees', WAITS, async (t) => {
  const dir = mktemp('gate-slot-cmd-');
  const started = join(dir, 'started');
  const cmd = ['--', process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(started)}, '')`];
  mkdirSync(join(dir, 'slots', 'slot-1'), { recursive: true });
  writeFileSync(join(dir, 'slots', 'slot-1', 'pid'), String(process.pid));
  const off = gate(dir, cmd, { HOUSE_GATE_SLOTS: '0' });
  assert.equal(off.status, 0, off.stderr);
  assert.ok(existsSync(started), 'gate off: the command starts');
  rmSync(started);
  const run = start(dir, cmd, undefined, t);
  try {
    assert.ok(await waitFor(() => /waiting for a slot/.test(run.err())), 'the gate reports that it waits');
    assert.match(run.err(), new RegExp(`held by pid ${process.pid}`));
    await sleep(800);
    assert.ok(!existsSync(started), 'gate on: the command has not started');
    rmSync(join(dir, 'slots', 'slot-1'), { recursive: true, force: true });
    const r = await run.done;
    assert.equal(r.code, 0, r.err);
    assert.ok(existsSync(started), 'the command ran once the slot freed');
    assert.match(r.err, /took slot 1 after waiting \d+s/);
    assert.deepEqual(listing(dir), []);
  } finally {
    run.child.kill('SIGKILL');
  }
});

test('gate-slot: a held slot past the wait limit warns and runs anyway, leaving the holder its slot', () => {
  const dir = mktemp('gate-slot-cmd-');
  mkdirSync(join(dir, 'slots', 'slot-1'), { recursive: true });
  writeFileSync(join(dir, 'slots', 'slot-1', 'pid'), String(process.pid));
  const r = gate(dir, ['--', process.execPath, '-e', 'console.log("ran anyway")'], { HOUSE_GATE_WAIT_S: '1' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'ran anyway\n');
  assert.match(r.stderr, /warning: no slot after 1s, running without one/);
  assert.equal(readFileSync(join(dir, 'slots', 'slot-1', 'pid'), 'utf8'), String(process.pid));
});

// A gate nested inside a gated command (a gated `verify` that runs a gated `npm test`) must not
// wait on its own parent's slot. The test's timeout is below the 60 s wait limit gateEnv sets,
// so an inner run that queued would be killed with its group and fail the test instead of passing late.
test('gate-slot: with one slot, a gate nested in a gated command runs at once and takes no slot', WAITS, async (t) => {
  const dir = mktemp('gate-slot-cmd-');
  const run = start(dir, ['--', process.execPath, GATE, '--', process.execPath, '-e', 'console.log("inner ran")'], undefined, t);
  const r = await run.done;
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'inner ran\n');
  assert.doesNotMatch(r.err, /waiting for a slot/);
  assert.deepEqual(listing(dir), []);
});

const printSlots = ['--', process.execPath, '-e', 'console.log(process.env.HOUSE_GATE_SLOTS)'];

test('gate-slot: a command run while holding a slot sees the gate off; one run without a slot sees the variable as it was', () => {
  const dir = mktemp('gate-slot-cmd-');
  assert.equal(gate(dir, printSlots).stdout, '0\n', 'holding a slot: the child sees HOUSE_GATE_SLOTS=0');
  assert.equal(gate(dir, printSlots, { HOUSE_GATE_SLOTS: '0' }).stdout, '0\n', 'gate off: unchanged');
  mkdirSync(join(dir, 'slots', 'slot-1'), { recursive: true });
  writeFileSync(join(dir, 'slots', 'slot-1', 'pid'), String(process.pid));
  const open = gate(dir, printSlots, { HOUSE_GATE_WAIT_S: '1' });
  assert.match(open.stderr, /running without one/);
  assert.equal(open.stdout, '1\n', 'failed open, holding no slot: unchanged');
});

// Control for the nested case: a second run that is not nested still queues behind a real holder.
test('gate-slot: a sibling run, not nested, still waits for the slot a running gate holds', WAITS, async (t) => {
  const dir = mktemp('gate-slot-cmd-');
  const release = join(dir, 'release');
  const holder = start(dir, ['--', process.execPath, '-e', `const fs = require('fs'); const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(release)})) clearInterval(t); }, 50)`], undefined, t);
  let sibling = { child: { kill: () => {} } };
  try {
    assert.ok(await waitFor(() => existsSync(join(dir, 'slots', 'slot-1', 'pid'))), 'the holder took its slot');
    sibling = start(dir, ['--', process.execPath, '-e', ''], undefined, t);
    assert.ok(await waitFor(() => /waiting for a slot/.test(sibling.err())), 'the sibling reports that it waits');
    assert.match(sibling.err(), new RegExp(`held by pid ${holder.child.pid}`));
    writeFileSync(release, '');
    assert.equal((await holder.done).code, 0);
    const r = await sibling.done;
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /took slot 1 after waiting \d+s/);
    assert.deepEqual(listing(dir), []);
  } finally {
    holder.child.kill('SIGKILL');
    sibling.child.kill('SIGKILL');
  }
});

// ===========================================================================
// recommended-packages.json: the catalogue the module vendors to .house/ (#711)
// ===========================================================================

const CATALOGUE_SRC = join(ROOT, 'plugins/house/modules/testing/files/recommended-packages.json');
const CATALOGUE_DEST = '.house/recommended-packages.json';
const catalogue = () => JSON.parse(readFileSync(CATALOGUE_SRC, 'utf8'));

test('recommended packages: the testing module vendors the catalogue to .house/, and this repo\'s lock records it', () => {
  const mod = JSON.parse(readFileSync(join(ROOT, 'plugins/house/modules/testing/module.json'), 'utf8'));
  assert.ok(mod.files.some((f) => f.src === 'files/recommended-packages.json' && f.dest === CATALOGUE_DEST), 'module.json registers the file');
  assert.equal(readFileSync(join(ROOT, CATALOGUE_DEST), 'utf8'), readFileSync(CATALOGUE_SRC, 'utf8'), 'the vendored copy is the source');
  const lock = JSON.parse(readFileSync(join(ROOT, '.house/lock.json'), 'utf8'));
  const row = lock.files.find((f) => f.path === CATALOGUE_DEST);
  assert.ok(row, 'the lock has a row for it');
  assert.equal(row.module, 'testing');
  assert.equal(row.source, 'modules/testing/files/recommended-packages.json');
});

test('recommended packages: the catalogue parses and carries the one test-runner entry', () => {
  const c = catalogue();
  assert.match(c.asOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(c.entries.map((e) => e.id), ['test-runner']);
  const [e] = c.entries;
  assert.equal(e.recommend.default, 'node --test');
  assert.deepEqual(e.recommend.when, { package: 'vitest', range: '^5.1', resolvedMin: '5.1.0' });
  assert.ok(e.acceptedReasons.length >= 2 && e.limits.length >= 1);
  assert.ok(e.sources.length >= 3 && e.sources.every((s) => /^https:\/\/github\.com\/dubbl-a\/house-rules\//.test(s)), 'sources are GitHub URLs an adopter can open');
});

test('recommended packages: every need has a name, a scope, and a pattern that compiles as a JavaScript regular expression', () => {
  const needs = catalogue().entries[0].needs;
  assert.deepEqual([...new Set(needs.map((n) => n.name))], ['module mocking', 'DOM environment', 'projects or workspace config', 'change-based selection', 'transforms']);
  for (const n of needs) {
    assert.ok(['tests', 'config'].includes(n.scope), `${n.name}: scope`);
    assert.ok(typeof n.pattern === 'string' && n.pattern.length > 0, `${n.name}: pattern`);
    assert.doesNotThrow(() => new RegExp(n.pattern), n.name);
  }
});

test('recommended packages: no pattern backtracks badly on a long run of spaces', () => {
  // A line of the keyword and tens of thousands of spaces, the shape that took the first transforms pattern seconds.
  const line = `${['im', 'port'].join('')}${' '.repeat(60000)}x`;
  for (const n of catalogue().entries[0].needs) {
    const re = new RegExp(n.pattern);
    const start = performance.now();
    re.test(line);
    assert.ok(performance.now() - start < 250, `${n.name}/${n.scope} took ${Math.round(performance.now() - start)} ms`);
  }
});

test('recommended packages: spies are not a need, and each pattern matches a line it should and misses one it should not', () => {
  // The trigger tokens are built here, not written out: `house doctor` reads this repo's own tests with these
  // patterns, and a literal would make this repo look like it needs Vitest.
  const VI = 'vi';
  const MOCK_MODULE = ['mock', 'module'].join('.');
  const DOM = ['js', 'dom'].join('');
  const HAPPY = ['happy', 'dom'].join('-');
  const TSX = 'tsx';
  const byName = Object.fromEntries(catalogue().entries[0].needs.map((n) => [`${n.name}/${n.scope}`, new RegExp(n.pattern)]));
  assert.ok(byName['module mocking/tests'].test(`${VI}.mock('./db.js')`));
  assert.ok(byName['module mocking/tests'].test(`${MOCK_MODULE}("x")`));
  assert.ok(!byName['module mocking/tests'].test(`const f = ${VI}.fn()`), 'vi.fn is not module mocking');
  assert.ok(!byName['module mocking/tests'].test(`${VI}.spyOn(a, "b")`), 'vi.spyOn is not module mocking');
  assert.ok(byName['DOM environment/tests'].test(`// @vitest-${'environment'} ${DOM}`));
  assert.ok(byName['DOM environment/tests'].test(`environment: '${HAPPY}'`));
  assert.ok(byName['projects or workspace config/config'].test('  projects: ['));
  assert.ok(byName['change-based selection/config'].test('vitest run --changed'));
  assert.ok(byName['transforms/tests'].test(`import { Page } from '../src/page.${TSX}'`));
  assert.ok(byName['transforms/tests'].test(`const p = await import("./page.${'jsx'}")`));
  assert.ok(!byName['transforms/tests'].test(`'src/a/b.${TSX}': 'x'`), 'a fixture file name is not an import');
  assert.ok(!byName['transforms/tests'].test("import { x } from './x.ts'"));
  assert.ok(byName['transforms/config'].test('  jsx: "automatic",'));
});
