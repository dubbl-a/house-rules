#!/usr/bin/env node
// scripts/house/gate-slot.mjs
//
// A machine-wide slot gate for a repo's local test gate, so overlapping runs from several agent
// sessions on one machine queue instead of loading it past its cores. Runner-agnostic: it wraps
// any command.
//
//   node scripts/house/gate-slot.mjs -- <command> [args...]
//
// takes one of HOUSE_GATE_SLOTS machine-wide slots (default 2, or 1 on a machine under 8 cores;
// 0 turns the gate off), runs the command with inherited stdio, releases the slot, and exits with
// the command's exit code (128 plus the signal number when a signal killed it, 127 when it could
// not start). SIGINT, SIGTERM and SIGHUP are forwarded to the command. With no command it prints
// usage and exits 2.
//
// A slot is a directory slot-<n> under HOUSE_GATE_SLOT_DIR (default house-gate-slots in the temp
// directory, one pool for every repo on the machine) holding a file `pid` with its holder's pid;
// mkdir without recursive is the arbiter, since one process wins it. A slot whose pid is dead, or
// that has no pid file after a few seconds, is stale and taken over under a lock. A run with no
// free slot says so on stderr, naming the holders, and polls every HOUSE_GATE_POLL_MS (default
// 2000). The gate fails open: after HOUSE_GATE_WAIT_S seconds (default 1800) without a slot, or
// on any filesystem error, it warns and runs without one. A slot is removed only by the process
// whose pid it records. While it holds a slot it runs the command with HOUSE_GATE_SLOTS=0, so a
// gate nested inside it (a gated `npm test` under a gated verify) runs at once instead of queuing.
// The variable is inherited, so every gated run started under a held slot skips the queue, related or not.
//
// As a module it exports the same functions, so a repo's own gate script can take a slot itself.

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// How long a slot with no pid file may stand before it counts as abandoned: the window between
// its mkdir and the pid write is milliseconds, so this is generous.
export const NOPID_GRACE_MS = 5000;

/** @param {string} dir @param {number} n */
export const slotPath = (dir, n) => join(dir, `slot-${n}`);

/** The pid a slot records, or 0 when it has none. @param {string} slot */
export const slotPid = (slot) => {
  try {
    const pid = Number(readFileSync(join(slot, 'pid'), 'utf8'));
    return Number.isInteger(pid) && pid > 0 ? pid : 0;
  } catch { return 0; }
};

// Only ESRCH means gone; EPERM is a live process owned by someone else.
/** @param {number} pid */
const isAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
};

// Why a slot is stale ('pid 123' or 'no pid'), or '' when it is held or already gone.
/** @param {string} slot */
export const staleReason = (slot) => {
  const pid = slotPid(slot);
  if (pid) return isAlive(pid) ? '' : `pid ${pid}`;
  try { return Date.now() - statSync(slot).mtimeMs > NOPID_GRACE_MS ? 'no pid' : ''; } catch { return ''; }
};

// A takeover lock older than this belongs to a taker that crashed, and may be removed.
export const LOCK_STALE_MS = 10000;
const RM = { recursive: true, force: true };

// Removes a slot judged stale for `reason`, and returns whether it did. Only the process that wins
// the mkdir of `<slot>.takeover` may remove, and it re-checks under the lock that the slot is still
// stale for the same reason. Without the lock, two processes that both judged a slot stale could
// interleave as: one removes it, a third makes it and writes its pid, the second removes that live
// slot. With it, every removal is preceded by a check that no other removal can slip between, and
// a slot made after the first removal is seen as held and left alone. A lock whose mtime is old
// belongs to a crashed taker and is removed, so the slot is not stuck; that removal alone is not
// guarded, which costs one more such race only after a crash.
/** @param {string} slot @param {string} reason */
const clearStale = (slot, reason) => {
  const lock = `${slot}.takeover`;
  try {
    mkdirSync(lock);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    try {
      if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, RM);
    } catch { /* the lock is gone or being removed: the next poll sees it */ }
    return false;
  }
  try {
    if (staleReason(slot) !== reason) return false;
    rmSync(slot, RM);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTEMPTY') return false;
    throw e;
  } finally {
    rmSync(lock, RM);
  }
};

// Takes the first free slot of `count` and returns its number, or 0 when all are held. mkdir without
// recursive is the arbiter: of several processes that find a slot free or just cleared, one mkdir
// succeeds. A slot found stale is removed through clearStale, then contested by mkdir again; losing
// any step of that to another process is not an error, the slot is skipped for this poll.
/** @param {string} dir @param {number} count @param {number} [pid] */
export const takeSlot = (dir, count, pid = process.pid) => {
  for (let n = 1; n <= count; n++) {
    const slot = slotPath(dir, n);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        mkdirSync(slot);
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const reason = staleReason(slot);
        if (attempt === 0 && reason && clearStale(slot, reason)) continue;
        break;
      }
      try {
        writeFileSync(join(slot, 'pid'), String(pid));
      } catch (e) {
        if (e.code === 'ENOENT') break;
        rmSync(slot, RM);
        throw e;
      }
      return n;
    }
  }
  return 0;
};

// Never removes a slot that no longer records `pid`.
/** @param {string} slot @param {number} [pid] */
export const releaseSlot = (slot, pid = process.pid) => {
  try { if (slot && slotPid(slot) === pid) rmSync(slot, RM); } catch { /* best effort */ }
};

/** The pids the first `count` slots record. @param {string} dir @param {number} count */
export const holders = (dir, count) => {
  const pids = [];
  for (let n = 1; n <= count; n++) { const pid = slotPid(slotPath(dir, n)); if (pid) pids.push(pid); }
  return pids;
};

/** @param {NodeJS.ProcessEnv} env @param {string} name @param {number} fallback */
const numFromEnv = (env, name, fallback) => {
  const n = Number(env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// The gate's settings from the HOUSE_GATE_* variables, with their defaults.
/** @param {NodeJS.ProcessEnv} [env] */
export const gateSettings = (env = process.env) => {
  const n = Number(env.HOUSE_GATE_SLOTS);
  const count = env.HOUSE_GATE_SLOTS && Number.isInteger(n) && n >= 0 ? n : availableParallelism() < 8 ? 1 : 2;
  return {
    count,
    dir: env.HOUSE_GATE_SLOT_DIR || join(tmpdir(), 'house-gate-slots'),
    waitS: numFromEnv(env, 'HOUSE_GATE_WAIT_S', 1800),
    pollMs: numFromEnv(env, 'HOUSE_GATE_POLL_MS', 2000),
  };
};

const sleep = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Waits for a slot and returns its path, or '' when the gate is off, the wait limit passed, or the
// directory could not be used; each of the last two is said on stderr through `say`. A line names
// the holders when the wait begins and again every `progressS` seconds.
/**
 * @param {{count: number, dir: string, waitS: number, pollMs: number}} settings
 * @param {{say?: (line: string) => void, progressS?: number}} [opts]
 * @returns {Promise<string>}
 */
export const acquireSlot = async ({ count, dir, waitS, pollMs }, { say = (line) => process.stderr.write(`gate-slot: ${line}\n`), progressS = 60 } = {}) => {
  if (count === 0) return '';
  const began = Date.now();
  const waited = () => Math.round((Date.now() - began) / 1000);
  const holderList = () => {
    const pids = holders(dir, count);
    return pids.length > 0 ? pids.join(', ') : 'unknown';
  };
  try {
    mkdirSync(dir, { recursive: true });
    let lastNote = 0;
    for (;;) {
      const n = takeSlot(dir, count);
      if (n) {
        if (lastNote) say(`took slot ${n} after waiting ${waited()}s`);
        return slotPath(dir, n);
      }
      if (Date.now() - began >= waitS * 1000) {
        say(`warning: no slot after ${waitS}s, running without one`);
        return '';
      }
      const now = Date.now();
      if (!lastNote) say(`waiting for a slot (${count} at once, held by pid ${holderList()})`);
      else if (now - lastNote >= progressS * 1000) say(`still waiting for a slot (${waited()}s, held by pid ${holderList()})`);
      if (!lastNote || now - lastNote >= progressS * 1000) lastNote = now;
      await sleep(pollMs);
    }
  } catch (e) {
    say(`warning: slot gate unavailable (${e.message}), running without a slot`);
    return '';
  }
};

const USAGE = 'usage: node scripts/house/gate-slot.mjs -- <command> [args...]';

/** @param {string[]} args */
const main = async (args) => {
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (args[0] !== '--' || args.length < 2) {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = 2;
    return;
  }
  const [cmd, ...cmdArgs] = args.slice(1);
  /** @type {import('node:child_process').ChildProcess | null} */
  let child = null;
  let held = '';
  const release = () => { const slot = held; held = ''; releaseSlot(slot); };
  process.on('exit', release);
  for (const sig of /** @type {NodeJS.Signals[]} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
    process.on(sig, () => {
      // While waiting there is no command yet: stop as the signal would have stopped us.
      if (!child) { release(); process.exit(128 + constants.signals[sig]); }
      try { child.kill(sig); } catch { /* already gone */ }
    });
  }
  held = await acquireSlot(gateSettings());
  child = spawn(cmd, cmdArgs, { stdio: 'inherit', env: held ? { ...process.env, HOUSE_GATE_SLOTS: '0' } : process.env });
  let failed = false;
  child.on('error', (e) => {
    failed = true;
    process.stderr.write(`gate-slot: ${cmd}: ${e.message}\n`);
    release();
    process.exitCode = 127;
  });
  child.on('close', (code, signal) => {
    release();
    if (!failed) process.exitCode = code ?? (signal ? 128 + constants.signals[signal] : 1);
  });
};

// A command only when run directly, never when imported.
const self = fileURLToPath(import.meta.url);
const invoked = (() => { try { return process.argv[1] ? realpathSync(process.argv[1]) : ''; } catch { return ''; } })();
if (invoked === realpathSync(self)) await main(process.argv.slice(2));
