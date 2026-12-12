// Worker thread for tests/module-files-testing.test.mjs: waits until workerData.startAt, calls
// takeSlot once on workerData.dir (one slot), and if it wins holds the slot for workerData.holdMs,
// then releases it. Posts {won, start, end} (the hold interval in epoch ms) or {error}. Not a test file.

import { workerData, parentPort } from 'node:worker_threads';
import { takeSlot, releaseSlot, slotPath } from '../plugins/house/modules/testing/files/gate-slot.mjs';

const { dir, startAt, holdMs } = workerData;
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Spin, not sleep, so every worker reaches the slot within a few microseconds of the others.
while (Date.now() < startAt) { /* wait for the shared start */ }
let result;
try {
  const n = takeSlot(dir, 1);
  if (n) {
    const start = Date.now();
    pause(holdMs);
    const end = Date.now();
    releaseSlot(slotPath(dir, n));
    result = { won: true, start, end };
  } else {
    result = { won: false };
  }
} catch (e) {
  result = { error: `${e.code} ${e.message}` };
}
parentPort?.postMessage(result);
