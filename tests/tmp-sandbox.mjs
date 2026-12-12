// Preloaded into every `node --test` process by the npm `test` script
// (`--import ./tests/tmp-sandbox.mjs`). Not a test file: the glob matches
// *.test.mjs only.
//
// Points TMPDIR at one fresh directory per process and removes it, with
// everything a test left inside, when the process ends: normal exit, a failed
// test, an uncaught throw, or SIGINT, SIGTERM and SIGHUP. Children a test spawns
// inherit TMPDIR, so their fixtures land in the same directory. A test file
// that forgets to remove its mkdtemp directories therefore cannot leave one
// behind (#708). A process killed with SIGKILL cannot clean up; the runner's own
// sandbox, the parent of that process's, still sweeps it. `node --test` run by
// hand without the flag does not get this; use `npm test`.
//
// HOUSE_TEST_TMP names the sandbox, for the test that checks it is in force.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sandbox = mkdtempSync(join(tmpdir(), 'house-test-tmp-'));
process.env.TMPDIR = sandbox;
process.env.HOUSE_TEST_TMP = sandbox;

const sweep = () => { try { rmSync(sandbox, { recursive: true, force: true }); } catch { /* best effort */ } };
process.on('exit', sweep);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    sweep();
    process.kill(process.pid, signal);
  });
}
