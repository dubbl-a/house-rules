// Tests for scripts/verify-suites.mjs: the runner end to end, with stub suites
// in place of the real three (VERIFY_SUITES_JSON), so a hang can be staged.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'scripts', 'verify-suites.mjs');

const stub = (name, code) => ({ name, argv: ['node', '-e', code] });

// The slot gate is off (HOUSE_GATE_SLOTS=0) unless a test sets it: a run inside `npm run verify` would
// otherwise queue behind the outer run's own slot, in the machine's real slot directory.
function verify(suites, env = {}) {
  const r = spawnSync('node', [SCRIPT], {
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, HOUSE_GATE_SLOTS: '0', VERIFY_SUITES_JSON: JSON.stringify(suites), ...env },
  });
  return { code: r.status, out: r.stdout, err: r.stderr, pid: r.pid };
}

test('suites that pass leave verify green', () => {
  const r = verify([stub('a', 'console.log("alpha")'), stub('b', 'console.log("beta")')]);
  assert.equal(r.code, 0);
  assert.match(r.out, /alpha/);
  assert.match(r.out, /beta/);
  assert.doesNotMatch(r.err, /verify: failed/);
});

test('a failing suite is named and the others still run to the end', () => {
  const r = verify([stub('bad', 'console.log("bad ran"); process.exit(3)'), stub('good', 'console.log("good ran")')]);
  assert.equal(r.code, 1);
  assert.match(r.out, /bad ran/);
  assert.match(r.out, /good ran/);
  assert.match(r.err, /verify: failed: bad$/m);
});

test('a hung suite is killed, named, its output printed, and verify fails', () => {
  const hang = 'console.log("before the hang"); setTimeout(() => {}, 600000)';
  const started = Date.now();
  const r = verify([stub('hung', hang), stub('fine', 'console.log("fine ran")')], { VERIFY_SUITE_TIMEOUT_S: '1' });
  // Wall time is the point: the kill must fire at the 1 s cap, not at the stub's own 600 s. 120 s leaves
  // a loaded machine room and still fails a kill that never came.
  assert.ok(Date.now() - started < 120000, 'the stub was not left to run its 600 s');
  assert.equal(r.code, 1);
  assert.match(r.out, /TIMED OUT/);
  assert.match(r.out, /before the hang/);
  assert.match(r.out, /fine ran/);
  assert.match(r.err, /verify: failed: hung \(timed out\)$/m);
});

test('a suite still running is named on stderr', () => {
  const r = verify([stub('slow', 'setTimeout(() => {}, 2500)')], { VERIFY_PROGRESS_S: '1' });
  assert.equal(r.code, 0);
  assert.match(r.err, /still running: slow \(\d+s\)/);
});

// The timeout is above the loops' own bounds; on abort verify's group and the stub's are killed.
test('SIGINT to verify takes its running suites down with it', { timeout: 60000 }, async (t) => {
  const pidFile = join(mkdtempSync(join(tmpdir(), 'verify-sig-')), 'pid');
  const stubCode = `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 600000)`;
  const child = spawn('node', [SCRIPT], {
    stdio: 'ignore',
    env: { ...process.env, HOUSE_GATE_SLOTS: '0', VERIFY_SUITES_JSON: JSON.stringify([stub('sleeper', stubCode)]) },
    detached: true,
  });
  t.signal.addEventListener('abort', () => {
    for (const pid of [child.pid, stubPid]) {
      if (pid > 0) { try { process.kill(-pid, 'SIGKILL'); } catch { /* gone (ESRCH), or a zombie group (EPERM, #425) */ } }
    }
  });
  const exited = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let stubPid = 0;
  try {
    // Bounds are generous because verify itself runs this under load (#374): a
    // pass returns as soon as the condition holds, so only a failure waits them out.
    for (let i = 0; i < 300 && !stubPid; i++) {
      await sleep(100);
      if (existsSync(pidFile)) stubPid = Number(readFileSync(pidFile, 'utf8')) || 0;
    }
    assert.ok(stubPid > 0, 'the stub suite started');
    child.kill('SIGINT');
    assert.equal((await exited).code, 130);
    // The stub leads its own process group (detached), so -pid reaches the group.
    // Only ESRCH means gone: while the killed stub waits to be reaped, macOS
    // answers EPERM (#425), so every other answer waits and asks again.
    let gone = false;
    for (let i = 0; i < 150 && !gone; i++) {
      try { process.kill(-stubPid, 0); } catch (e) { gone = e.code === 'ESRCH'; }
      if (!gone) await sleep(100);
    }
    assert.ok(gone, 'the stub suite process group is gone');
  } finally {
    // Only the pids this test started.
    if (stubPid > 0) { try { process.kill(-stubPid, 'SIGKILL'); } catch { /* gone */ } }
    child.kill('SIGKILL');
  }
});

// The machine-wide slot gate. Every test gets its own slot directory (HOUSE_GATE_SLOT_DIR) under a temp
// directory it removes when done, so none touches the machine's real slots or leaves a fixture behind.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (cond, ms = 20000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (cond()) return true;
  return false;
};

async function withDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'verify-gate-test-'));
  try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

const gateEnv = (dir, extra = {}) => ({
  HOUSE_GATE_SLOTS: '1',
  HOUSE_GATE_SLOT_DIR: join(dir, 'slots'),
  HOUSE_GATE_POLL_MS: '100',
  HOUSE_GATE_WAIT_S: '60',
  ...extra,
});

// Starts a verify run without waiting for it; err() is its stderr so far. Verify leads its own
// process group and test context `t` kills that group when it aborts (its timeout passed), so a
// test parked on `done` ends instead of hanging; signals a test sends itself reach verify alone.
const WAITS = { timeout: 30000 };
const killOnAbort = (t, child) => t?.signal.addEventListener('abort', () => {
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone (ESRCH), or a zombie group (EPERM, #425) */ }
});
function start(suites, env, t) {
  const child = spawn('node', [SCRIPT], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VERIFY_SUITES_JSON: JSON.stringify(suites), ...env },
    detached: true,
  });
  killOnAbort(t, child);
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { err += c; });
  const done = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal, out, err })));
  return { child, done, err: () => err };
}

const mark = (file) => `require('fs').writeFileSync(${JSON.stringify(file)}, String(Date.now()))`;
const plant = (dir, n, pid) => {
  mkdirSync(join(dir, 'slots', `slot-${n}`), { recursive: true });
  if (pid !== undefined) writeFileSync(join(dir, 'slots', `slot-${n}`, 'pid'), String(pid));
};
const listing = (dir) => readdirSync(join(dir, 'slots'));

test('with one slot, a second run waits, says so, and starts only after the first ends', WAITS, (t) => withDir(async (dir) => {
  const at = (f) => join(dir, f);
  const a = start([stub('a', `${mark(at('a-started'))}; setTimeout(() => { ${mark(at('a-ended'))} }, 1200)`)], gateEnv(dir), t);
  assert.ok(await waitFor(() => existsSync(at('a-started'))), 'the first run took its slot and started');
  const b = start([stub('b', mark(at('b-started')))], gateEnv(dir), t);
  const [ra, rb] = await Promise.all([a.done, b.done]);
  assert.equal(ra.code, 0);
  assert.equal(rb.code, 0);
  assert.ok(Number(readFileSync(at('b-started'), 'utf8')) > Number(readFileSync(at('a-ended'), 'utf8')), 'b started after a ended');
  assert.match(rb.err, new RegExp(`waiting for a slot.*pid ${a.child.pid}`));
  assert.match(rb.err, /took slot 1 after waiting \d+s/);
  assert.doesNotMatch(ra.err, /waiting for a slot/);
}));

test('with two slots, two runs overlap', WAITS, (t) => withDir(async (dir) => {
  const at = (f) => join(dir, f);
  // Each run exits 1 unless it sees the other start within 3 s, so one slot would fail it.
  const peer = (me, other) => stub(me, `const fs = require('fs'); ${mark(at(me))}; const t = Date.now();
    const i = setInterval(() => { if (fs.existsSync(${JSON.stringify(at(other))})) clearInterval(i); else if (Date.now() - t > 3000) process.exit(1); }, 25)`);
  const a = start([peer('a-started', 'b-started')], gateEnv(dir, { HOUSE_GATE_SLOTS: '2' }), t);
  const b = start([peer('b-started', 'a-started')], gateEnv(dir, { HOUSE_GATE_SLOTS: '2' }), t);
  const [ra, rb] = await Promise.all([a.done, b.done]);
  assert.equal(ra.code, 0, ra.out);
  assert.equal(rb.code, 0, rb.out);
  assert.doesNotMatch(ra.err + rb.err, /waiting for a slot/);
}));

test('a slot left by a dead pid is taken over', () => withDir((dir) => {
  const dead = spawnSync('node', ['-e', '']).pid;
  plant(dir, 1, dead);
  const seen = join(dir, 'seen');
  const holder = `require('fs').writeFileSync(${JSON.stringify(seen)}, require('fs').readFileSync(${JSON.stringify(join(dir, 'slots', 'slot-1', 'pid'))}, 'utf8')`;
  const r = verify([stub('s', `${holder})`)], gateEnv(dir));
  assert.equal(r.code, 0);
  assert.equal(readFileSync(seen, 'utf8'), String(r.pid), 'the slot now records the new holder');
  assert.doesNotMatch(r.err, /waiting for a slot|warning/);
}));

test('a slot with no pid file is taken over once it is old, and waited on while it is fresh', () => withDir((dir) => {
  plant(dir, 1);
  const fresh = verify([stub('s', 'console.log("ran")')], gateEnv(dir, { HOUSE_GATE_WAIT_S: '1' }));
  assert.match(fresh.err, /waiting for a slot/);
  assert.match(fresh.err, /warning: no slot after 1s/);
  assert.ok(existsSync(join(dir, 'slots', 'slot-1')), 'a fresh slot is left alone');
  const old = (Date.now() - 3600000) / 1000;
  utimesSync(join(dir, 'slots', 'slot-1'), old, old);
  const r = verify([stub('s', 'console.log("ran")')], gateEnv(dir, { HOUSE_GATE_WAIT_S: '1' }));
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.err, /waiting for a slot|warning/);
  assert.deepEqual(listing(dir), []);
}));

test('HOUSE_GATE_SLOTS=0 takes no slot and creates none', () => withDir((dir) => {
  plant(dir, 1, process.pid);
  const r = verify([stub('s', 'console.log("ran")')], gateEnv(dir, { HOUSE_GATE_SLOTS: '0' }));
  assert.equal(r.code, 0);
  assert.match(r.out, /ran/);
  assert.doesNotMatch(r.err, /waiting for a slot/);
  assert.deepEqual(listing(dir), ['slot-1'], 'only the planted holder is there');
  const bare = verify([stub('s', 'console.log("ran")')], gateEnv(dir, { HOUSE_GATE_SLOTS: '0', HOUSE_GATE_SLOT_DIR: join(dir, 'never') }));
  assert.equal(bare.code, 0);
  assert.ok(!existsSync(join(dir, 'never')), 'not even the slot directory is created');
}));

test('when the wait limit expires the run proceeds with a warning and the holder keeps its slot', () => withDir((dir) => {
  plant(dir, 1, process.pid);
  const r = verify([stub('s', 'console.log("ran anyway")')], gateEnv(dir, { HOUSE_GATE_WAIT_S: '1' }));
  assert.equal(r.code, 0);
  assert.match(r.out, /ran anyway/);
  assert.match(r.err, /warning: no slot after 1s, running without one/);
  assert.equal(readFileSync(join(dir, 'slots', 'slot-1', 'pid'), 'utf8'), String(process.pid));
}));

test('a gate that cannot use its directory warns and runs without a slot', () => withDir((dir) => {
  writeFileSync(join(dir, 'file'), 'not a directory');
  const r = verify([stub('s', 'console.log("ran anyway")')], gateEnv(dir, { HOUSE_GATE_SLOT_DIR: join(dir, 'file', 'slots') }));
  assert.equal(r.code, 0);
  assert.match(r.out, /ran anyway/);
  assert.match(r.err, /warning: slot gate unavailable/);
}));

test('the slot is gone after a normal end', () => withDir((dir) => {
  const during = join(dir, 'during');
  const r = verify([stub('s', `require('fs').writeFileSync(${JSON.stringify(during)}, JSON.stringify(require('fs').readdirSync(${JSON.stringify(join(dir, 'slots'))})))`)], gateEnv(dir));
  assert.equal(r.code, 0);
  assert.equal(readFileSync(during, 'utf8'), '["slot-1"]', 'the run held a slot while it ran');
  assert.deepEqual(listing(dir), []);
}));

// A suite that runs the gate itself (npm test behind scripts/house/gate-slot.mjs) must not queue
// behind the slot verify holds for it.
test('a suite run while verify holds a slot sees the gate off, and one run without a slot does not', () => withDir((dir) => {
  const seen = join(dir, 'seen');
  const suite = [stub('s', `require('fs').writeFileSync(${JSON.stringify(seen)}, String(process.env.HOUSE_GATE_SLOTS))`)];
  assert.equal(verify(suite, gateEnv(dir)).code, 0);
  assert.equal(readFileSync(seen, 'utf8'), '0', 'holding a slot: the suite sees HOUSE_GATE_SLOTS=0');
  plant(dir, 1, process.pid);
  assert.equal(verify(suite, gateEnv(dir, { HOUSE_GATE_WAIT_S: '1' })).code, 0);
  assert.equal(readFileSync(seen, 'utf8'), '1', 'failed open, holding no slot: unchanged');
}));

test('the slot is gone after a failing suite', () => withDir((dir) => {
  const r = verify([stub('bad', 'process.exit(3)')], gateEnv(dir));
  assert.equal(r.code, 1);
  assert.deepEqual(listing(dir), []);
}));

test('the slot is gone after SIGTERM', WAITS, (t) => withDir(async (dir) => {
  const run = start([stub('sleeper', 'setTimeout(() => {}, 600000)')], gateEnv(dir), t);
  try {
    assert.ok(await waitFor(() => existsSync(join(dir, 'slots', 'slot-1', 'pid'))), 'the run took its slot');
    run.child.kill('SIGTERM');
    assert.equal((await run.done).code, 143);
    assert.deepEqual(listing(dir), []);
  } finally {
    run.child.kill('SIGKILL');
  }
}));

// Negative control for the waiting tests: the same planted holder, once with the gate on and once off.
// With the gate on, the run must not start (and SIGTERM during the wait must not remove the holder's
// slot); with it off, the run starts at once, so the "did not start" check can tell the two apart.
test('a live holder that never releases keeps the next run waiting; with the gate off it starts', WAITS, (t) => withDir(async (dir) => {
  const started = join(dir, 'b-started');
  plant(dir, 1, process.pid);
  const off = verify([stub('b', mark(started))], gateEnv(dir, { HOUSE_GATE_SLOTS: '0' }));
  assert.equal(off.code, 0);
  assert.ok(existsSync(started), 'gate off: the run starts');
  rmSync(started);
  const b = start([stub('b', mark(started))], gateEnv(dir, { HOUSE_GATE_WAIT_S: '600' }), t);
  try {
    assert.ok(await waitFor(() => /waiting for a slot/.test(b.err())), 'the run reports that it waits');
    await sleep(1000);
    assert.ok(!existsSync(started), 'gate on: the run has not started');
    b.child.kill('SIGTERM');
    assert.equal((await b.done).code, 143);
    assert.equal(readFileSync(join(dir, 'slots', 'slot-1', 'pid'), 'utf8'), String(process.pid), 'the holder keeps its slot');
  } finally {
    b.child.kill('SIGKILL');
  }
}));
