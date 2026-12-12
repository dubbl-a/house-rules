// Tests for scripts/verify-slot.mjs: stale-slot takeover under a race, and the release pid check.
// The race runs real parallel threads (tests/verify-slot-worker.mjs) against one stale slot, since
// two processes both judging a slot stale and both ending up holding it is the failure (#710).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { releaseSlot, slotPath, takeSlot } from '../scripts/verify-slot.mjs';

const WORKERS = 16;
const ROUNDS = 8;
const WORKER = new URL('./verify-slot-worker.mjs', import.meta.url);

// One round: WORKERS threads reach one planted stale slot at the same instant.
async function race(dir) {
  const startAt = Date.now() + 150;
  const results = await Promise.all(Array.from({ length: WORKERS }, () => new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { workerData: { dir, startAt, holdMs: 40 } });
    w.once('message', resolve);
    w.once('error', reject);
  })));
  return results;
}

// Runs ROUNDS rounds, each on a fresh stale slot made by `plant`, and checks no two holds overlapped.
async function raceRounds(plant) {
  const root = mkdtempSync(join(tmpdir(), 'verify-slot-race-'));
  try {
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
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('racing for a slot left by a dead pid never gives it to two holders', () => {
  const dead = spawnSync('node', ['-e', '']).pid;
  return raceRounds((slot) => { mkdirSync(slot); writeFileSync(join(slot, 'pid'), String(dead)); });
});

test('racing for a slot with no pid file never gives it to two holders', () => raceRounds((slot) => {
  mkdirSync(slot);
  const old = (Date.now() - 3600000) / 1000;
  utimesSync(slot, old, old);
}));

test('release removes only a slot that records this pid', () => {
  const dir = mkdtempSync(join(tmpdir(), 'verify-slot-release-'));
  try {
    const slot = slotPath(dir, 1);
    assert.equal(takeSlot(dir, 1, 4242), 1);
    releaseSlot(slot, 4343);
    assert.ok(existsSync(slot), 'a slot recording another pid is left alone');
    releaseSlot(slot, 4242);
    assert.ok(!existsSync(slot), 'a slot recording the releaser is removed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
