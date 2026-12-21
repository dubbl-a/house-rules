// Imported as the first import of every test file under tests/, so a test run
// by any command, `node --test <file>` included, gets it. The npm `test` script
// also preloads it (`--import ./tests/tmp-sandbox.mjs`); both resolve to one
// module URL, so it evaluates once per process. Not a test file: the glob
// matches *.test.mjs only.
//
// It must stay the first import: ES modules evaluate in source order, so a
// file's own top-level `mkdtempSync(join(tmpdir(), ...))` and the helpers it
// imports see the sandbox only if this ran before them. tmp-sandbox.test.mjs
// fails any test file that does not lead with it.
//
// Points TMPDIR at one fresh directory per process and removes it, with
// everything a test left inside, when the process ends: normal exit, a failed
// test, an uncaught throw, or SIGINT, SIGTERM and SIGHUP. Children a test spawns
// inherit TMPDIR, so their fixtures land in the same directory. A test file
// that forgets to remove its mkdtemp directories therefore cannot leave one
// behind (#708). A process killed with SIGKILL cannot clean up; the runner's own
// sandbox, the parent of that process's, still sweeps it. The shell suites and
// any script that is not a test file do not import this and get no sandbox.
//
// HOUSE_TEST_TMP names the sandbox, for the test that checks it is in force.
//
// It also turns off git's automatic maintenance for every git process under a
// test (#909): `git commit` starts a detached `git maintenance run --auto`, and
// after a commit of many files its `git repack` was still writing into
// .git/objects/pack when the test deleted the repo, which failed with
// ENOTEMPTY. Set through the environment, so the repos a test or the CLI under
// test creates need no setup of their own; an existing list is appended to.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sandbox = mkdtempSync(join(tmpdir(), 'house-test-tmp-'));
process.env.TMPDIR = sandbox;
process.env.HOUSE_TEST_TMP = sandbox;

const configs = Number(process.env.GIT_CONFIG_COUNT ?? 0);
process.env[`GIT_CONFIG_KEY_${configs}`] = 'maintenance.auto';
process.env[`GIT_CONFIG_VALUE_${configs}`] = 'false';
process.env.GIT_CONFIG_COUNT = String(configs + 1);

const sweep = () => { try { rmSync(sandbox, { recursive: true, force: true }); } catch { /* best effort */ } };
process.on('exit', sweep);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    sweep();
    process.kill(process.pid, signal);
  });
}
