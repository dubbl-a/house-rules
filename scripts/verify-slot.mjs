// The machine-wide slot gate of scripts/verify-suites.mjs, as functions of the slot directory, so
// tests/verify-slot.test.mjs can race them. A slot is a directory slot-<n> in `dir` holding a file
// `pid` with its holder's pid; mkdir without recursive is the arbiter, since one process wins it.

import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
