#!/usr/bin/env node
// Runs the three long, independent suites of `npm run verify` side by side:
// npm test, the guard hook tests, the git-hook floor tests. None reads what
// another writes (each builds its fixtures under its own mktemp directory), so
// the only cost of overlapping them is that their output cannot stream. Each
// suite's output is held and printed whole, in a fixed order, when all three
// have finished; a line on stderr says when each one ends. Every suite runs to
// the end even when another fails, and the exit is 1 if any did.
// A suite that hangs does not hold verify forever: past VERIFY_SUITE_TIMEOUT_S
// (default 1800, several times the slowest suite's normal run) it is killed,
// its output so far is printed, and verify names it as timed out. While suites
// run, a line on stderr every VERIFY_PROGRESS_S seconds (default 60) names the
// ones still going. VERIFY_SUITES_JSON, a JSON array of {name, argv}, replaces
// the suite list; the tests use it to run a stub that sleeps. Each suite is in
// its own process group, so on SIGINT, SIGTERM or SIGHUP verify signals every
// suite still running before it exits; without that, Ctrl-C leaves them going.
// The exit status is set, not forced, so a pipe reader still gets every byte.
// Before any suite starts, verify takes one of VERIFY_SLOTS machine-wide slots (default 2, or 1 on a
// machine under 8 cores; VERIFY_SLOTS=0 turns the gate off), so overlapping runs from several
// sessions queue instead of loading the machine past its cores. A slot is a directory
// slot-<n> under VERIFY_SLOT_DIR (default house-verify-slots in the temp directory), made with
// mkdir, which only one process can win, and holding the owner's pid. A slot whose pid is dead, or
// that has no pid file after a few seconds, is stale and taken over. A run with no free slot says so
// on stderr, naming the holders, and polls every VERIFY_SLOT_POLL_MS (default 2000), repeating the
// line every VERIFY_PROGRESS_S. The gate fails open: after VERIFY_SLOT_WAIT_S seconds (default 1800)
// without a slot, or on any filesystem error, verify warns and runs without one. The slot is
// removed when verify ends, however it ends, and only if it still holds this process's pid.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const numFromEnv = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const TIMEOUT_S = numFromEnv('VERIFY_SUITE_TIMEOUT_S', 1800);
const PROGRESS_S = numFromEnv('VERIFY_PROGRESS_S', 60);
const SLOT_POLL_MS = numFromEnv('VERIFY_SLOT_POLL_MS', 2000);
const SLOT_WAIT_S = numFromEnv('VERIFY_SLOT_WAIT_S', 1800);
const SLOT_DIR = process.env.VERIFY_SLOT_DIR || join(tmpdir(), 'house-verify-slots');
// How long a slot with no pid file may stand before it counts as abandoned: the window between
// its mkdir and the pid write is milliseconds, so this is generous.
const SLOT_NOPID_GRACE_MS = 5000;
const slotCount = () => {
  const n = Number(process.env.VERIFY_SLOTS);
  if (process.env.VERIFY_SLOTS && Number.isInteger(n) && n >= 0) return n;
  return availableParallelism() < 8 ? 1 : 2;
};
const SUITES = process.env.VERIFY_SUITES_JSON
  ? JSON.parse(process.env.VERIFY_SUITES_JSON)
  : ['test', 'test:hooks', 'test:githooks'].map((name) => ({ name, argv: ['npm', 'run', name] }));
const running = new Map();

const say = (line) => process.stderr.write(`verify: ${line}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slotPath = (n) => join(SLOT_DIR, `slot-${n}`);
const slotPid = (dir) => {
  try {
    const pid = Number(readFileSync(join(dir, 'pid'), 'utf8'));
    return Number.isInteger(pid) && pid > 0 ? pid : 0;
  } catch { return 0; }
};
// Only ESRCH means gone; EPERM is a live process owned by someone else.
const isAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
};
// Why a slot is stale ('pid 123' or 'no pid'), or '' when it is held or already gone.
const staleReason = (dir) => {
  const pid = slotPid(dir);
  if (pid) return isAlive(pid) ? '' : `pid ${pid}`;
  try { return Date.now() - statSync(dir).mtimeMs > SLOT_NOPID_GRACE_MS ? 'no pid' : ''; } catch { return ''; }
};
// Takes the first free slot of `count` and returns its number, or 0 when all are held. mkdir without
// recursive is the arbiter: of several processes that find a slot free or stale, one mkdir succeeds.
// A stale slot is removed only if it is still stale for the same reason at the moment of removal,
// so a slot another process has just taken over is left alone.
const takeSlot = (count) => {
  for (let n = 1; n <= count; n++) {
    const dir = slotPath(n);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        mkdirSync(dir);
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const reason = staleReason(dir);
        if (reason && attempt === 0 && staleReason(dir) === reason) rmSync(dir, { recursive: true, force: true });
        else break;
        continue;
      }
      try {
        writeFileSync(join(dir, 'pid'), String(process.pid));
      } catch (e) {
        rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      return n;
    }
  }
  return 0;
};
let heldSlot = '';
const releaseSlot = () => {
  const dir = heldSlot;
  heldSlot = '';
  // Never remove a slot that no longer records this process.
  try { if (dir && slotPid(dir) === process.pid) rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
};
const holders = (count) => {
  const pids = [];
  for (let n = 1; n <= count; n++) { const pid = slotPid(slotPath(n)); if (pid) pids.push(pid); }
  return pids.length > 0 ? pids.join(', ') : 'unknown';
};
const acquireSlot = async () => {
  const count = slotCount();
  if (count === 0) return;
  const began = Date.now();
  const waited = () => Math.round((Date.now() - began) / 1000);
  try {
    mkdirSync(SLOT_DIR, { recursive: true });
    let lastNote = 0;
    for (;;) {
      const n = takeSlot(count);
      if (n) {
        heldSlot = slotPath(n);
        if (lastNote) say(`took slot ${n} after waiting ${waited()}s`);
        return;
      }
      if (Date.now() - began >= SLOT_WAIT_S * 1000) {
        say(`warning: no slot after ${SLOT_WAIT_S}s, running without one`);
        return;
      }
      const now = Date.now();
      if (!lastNote) say(`waiting for a slot (${count} at once, held by pid ${holders(count)})`);
      else if (now - lastNote >= PROGRESS_S * 1000) say(`still waiting for a slot (${waited()}s, held by pid ${holders(count)})`);
      if (!lastNote || now - lastNote >= PROGRESS_S * 1000) lastNote = now;
      await sleep(SLOT_POLL_MS);
    }
  } catch (e) {
    say(`warning: slot gate unavailable (${e.message}), running without a slot`);
  }
};
process.on('exit', releaseSlot);

const run = ({ name, argv }) => new Promise((resolve) => {
  const started = Date.now();
  const chunks = [];
  const label = argv.join(' ');
  // Its own process group, so a timeout reaches npm's children, not just npm.
  const child = spawn(argv[0], argv.slice(1), { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  child.stdout.on('data', (c) => chunks.push(c));
  child.stderr.on('data', (c) => chunks.push(c));
  running.set(name, { started, pid: child.pid });
  let ended = false;
  let timedOut = false;
  const done = (code, note = '') => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    running.delete(name);
    const secs = Math.round((Date.now() - started) / 1000);
    process.stderr.write(`finished ${label}: exit ${code}, ${secs}s${note}\n`);
    resolve({ name, label, code, secs, timedOut, out: Buffer.concat(chunks).toString('utf8') });
  };
  const timer = setTimeout(() => {
    timedOut = true;
    chunks.push(Buffer.from(`\nverify: ${label} timed out after ${TIMEOUT_S}s and was killed\n`));
    try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
    done(1, ` (timed out after ${TIMEOUT_S}s)`);
  }, TIMEOUT_S * 1000);
  child.on('error', (e) => { chunks.push(Buffer.from(`${e.message}\n`)); done(1, ' (did not start)'); });
  child.on('close', (code, signal) => done(code ?? (signal ? 1 : 0), signal ? ` (${signal})` : ''));
});

for (const [sig, code] of Object.entries({ SIGINT: 130, SIGTERM: 143, SIGHUP: 129 })) {
  process.on(sig, () => {
    for (const { pid } of running.values()) {
      try { process.kill(-pid, 'SIGTERM'); } catch { /* already gone */ }
    }
    releaseSlot();
    process.exit(code);
  });
}

await acquireSlot();

const progress = setInterval(() => {
  const now = Date.now();
  const names = [...running].map(([n, r]) => `${n} (${Math.round((now - r.started) / 1000)}s)`);
  if (names.length > 0) process.stderr.write(`still running: ${names.join(', ')}\n`);
}, PROGRESS_S * 1000);

const results = await Promise.all(SUITES.map(run));
clearInterval(progress);
for (const r of results) {
  const how = r.timedOut ? 'TIMED OUT' : `exit ${r.code}`;
  process.stdout.write(`\n===== ${r.label} (${how}, ${r.secs}s) =====\n${r.out}`);
}
const failed = results.filter((r) => r.code !== 0).map((r) => (r.timedOut ? `${r.name} (timed out)` : r.name));
if (failed.length > 0) {
  console.error(`\nverify: failed: ${failed.join(', ')}`);
  // Not process.exit: on a pipe it can cut off output still being flushed.
  process.exitCode = 1;
}
