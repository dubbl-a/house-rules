// Tests for the vendored deployment module files under plugins/house/modules/
// (deployment/{deploy-guards,assert-main-at-origin}.mjs).
//
// These are the literal files a consuming repo gets copied into
// scripts/house/** by `house render` (module.json's files[] entries) — they
// are tested here directly at their files/ source path, not through the
// render pipeline (that's tests/cli-house.test.mjs's job). One file per
// module; the helpers they share are in module-files-helpers.mjs.
//
// Every sandbox is a throwaway dir under the OS tmpdir. No network calls.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, mktemp, runNode, makeRepoWithOrigin } from './module-files-helpers.mjs';

const ASSERT_MAIN = join(ROOT, 'plugins/house/modules/deployment/files/assert-main-at-origin.mjs');
const DEPLOY_GUARDS = join(ROOT, 'plugins/house/modules/deployment/files/deploy-guards.mjs');

const ASSERT_MAIN_URL = pathToFileURL(ASSERT_MAIN).href;
const DEPLOY_GUARDS_URL = pathToFileURL(DEPLOY_GUARDS).href;

/** Runs `code` in `cwd` with `m` bound to deploy-guards.mjs, which re-exports assertMainAtOrigin. */
function runGuard(cwd, code, env = {}) {
  return runNode(`import(${JSON.stringify(DEPLOY_GUARDS_URL)}).then((m) => { ${code}; });`, { cwd, env });
}

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

/** Commits one file and returns the new HEAD. */
function commitFile(dir, name, body) {
  writeFileSync(join(dir, name), body);
  git(dir, 'add', name);
  git(dir, 'commit', '-q', '-m', `add ${name}`);
  return git(dir, 'rev-parse', 'HEAD');
}

/** makeRepoWithOrigin plus a second clone that pushed one more commit `work` has not fetched. */
function repoBehindOrigin() {
  const { base, work, origin } = makeRepoWithOrigin('main');
  const other = join(base, 'other');
  execFileSync('git', ['clone', '-q', '-b', 'main', origin, other]);
  git(other, 'config', 'user.email', 'test@example.com');
  git(other, 'config', 'user.name', 'House Test');
  const tip = commitFile(other, 'g', 'y\n');
  git(other, 'push', '-q', 'origin', 'main');
  return { base, work, origin, tip };
}

/**
 * A `git` on PATH that logs each ls-remote and its GIT_TERMINAL_PROMPT, then runs `onLsRemote`
 * (shell) or the real git.
 */
function fakeGitEnv(onLsRemote = '') {
  const dir = mktemp('house-fake-git-');
  const log = join(dir, 'log');
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(dir, 'git'), `#!/bin/sh
if [ "$1" = ls-remote ]; then
  echo "$* prompt=$GIT_TERMINAL_PROMPT" >> '${log}'
  ${onLsRemote || ':'}
fi
exec '${real}' "$@"
`, { mode: 0o755 });
  return { env: { PATH: `${dir}:${process.env.PATH}` }, calls: () => readFileSync(log, 'utf8').trim().split('\n') };
}

// ===========================================================================
// deployment/assert-main-at-origin.mjs + deployment/deploy-guards.mjs
// ===========================================================================

test('assert-main-at-origin: syntax-imports cleanly and exports the documented surface', async () => {
  const mod = await import(ASSERT_MAIN_URL);
  assert.equal(typeof mod.resolveDefaultBranch, 'function');
  assert.equal(typeof mod.requireEscapeHatchReason, 'function');
  assert.equal(typeof mod.assertMainAtOrigin, 'function');
});

test('deploy-guards: syntax-imports cleanly (including its relative import of assert-main-at-origin.mjs)', async () => {
  const mod = await import(DEPLOY_GUARDS_URL);
  assert.equal(typeof mod.assertMainAtOrigin, 'function');
  assert.equal(typeof mod.resolveDefaultBranch, 'function');
  assert.equal(typeof mod.assertCiGreen, 'function');
  assert.equal(typeof mod.assertPrProvenance, 'function');
  assert.equal(typeof mod.assertChecksPass, 'function');
});

test('deploy-guards: evaluateCiGreen fails CLOSED on zero check runs (pure helper, no gh/git needed)', async () => {
  const { evaluateCiGreen } = await import(DEPLOY_GUARDS_URL);
  const result = evaluateCiGreen([]);
  assert.equal(result.ok, false, 'zero runs must never read as passing');
  assert.equal(result.total, 0);
  assert.deepEqual(result.failing, []);
});

test('deploy-guards: evaluateCiGreen passes only when every run concluded success', async () => {
  const { evaluateCiGreen } = await import(DEPLOY_GUARDS_URL);
  assert.equal(evaluateCiGreen([{ name: 'a', conclusion: 'success' }]).ok, true);
  const mixed = evaluateCiGreen([{ name: 'a', conclusion: 'success' }, { name: 'b', conclusion: 'failure' }]);
  assert.equal(mixed.ok, false);
  assert.equal(mixed.failing.length, 1);
  assert.equal(mixed.failing[0].name, 'b');
});

test('deploy-guards: evaluateCiGreen counts neutral as passing, and nothing else beside success', async () => {
  const { evaluateCiGreen } = await import(DEPLOY_GUARDS_URL);
  const neutral = evaluateCiGreen([{ name: 'a', conclusion: 'success' }, { name: 'review', conclusion: 'neutral' }]);
  assert.equal(neutral.ok, true, 'GitHub defines neutral as non-failing');
  assert.equal(neutral.passing, 2);
  const withFailure = evaluateCiGreen([{ name: 'review', conclusion: 'neutral' }, { name: 'b', conclusion: 'failure' }]);
  assert.equal(withFailure.ok, false);
  assert.deepEqual(withFailure.failing.map((f) => f.name), ['b']);
  const skipped = evaluateCiGreen([{ name: 'a', conclusion: 'skipped' }]);
  assert.equal(skipped.ok, false, 'skipped is not a pass');
  const pending = evaluateCiGreen([{ name: 'a', conclusion: 'success' }, { name: 'b', conclusion: null }]);
  assert.equal(pending.ok, false, 'a run still in progress (null conclusion) is not a pass');
  assert.equal(pending.failing[0].conclusion, null);
});

test('deploy-guards: evaluateCiGreen fails stale, action_required, cancelled, and an upper-case NEUTRAL', async () => {
  const { evaluateCiGreen } = await import(DEPLOY_GUARDS_URL);
  for (const conclusion of ['stale', 'action_required', 'cancelled', 'NEUTRAL']) {
    const result = evaluateCiGreen([{ name: 'a', conclusion: 'success' }, { name: 'b', conclusion }]);
    assert.equal(result.ok, false, `${conclusion} is not a pass`);
    assert.deepEqual(result.failing, [{ name: 'b', conclusion }]);
  }
});

test('deploy-guards: evaluatePrProvenance requires at least one merged PR', async () => {
  const { evaluatePrProvenance } = await import(DEPLOY_GUARDS_URL);
  assert.equal(evaluatePrProvenance([]).ok, false);
  assert.equal(evaluatePrProvenance([{ number: 1, merged_at: null }]).ok, false);
  const ok = evaluatePrProvenance([{ number: 1, merged_at: null }, { number: 2, merged_at: '2026-01-01T00:00:00Z' }]);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.mergedPulls, [2]);
});

test('deploy-guards: evaluatePrProvenance with a branch counts only a PR merged into it (#1006)', async () => {
  const { evaluatePrProvenance } = await import(DEPLOY_GUARDS_URL);
  const into = (ref, number) => ({ number, merged_at: '2026-01-01T00:00:00Z', base: { ref } });
  assert.equal(evaluatePrProvenance([into('side', 1)], 'main').ok, false);
  assert.equal(evaluatePrProvenance([{ number: 1, merged_at: '2026-01-01T00:00:00Z' }], 'main').ok, false, 'no base is not a match');
  assert.deepEqual(evaluatePrProvenance([into('side', 1), into('main', 2)], 'main'), { ok: true, mergedPulls: [2] });
});

test('assert-main-at-origin: resolveDefaultBranch prefers house.json defaultBranch over autodetection', () => {
  const { work } = makeRepoWithOrigin('main');
  writeFileSync(join(work, 'house.json'), JSON.stringify({ defaultBranch: 'custom-branch' }));
  const res = runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => { process.chdir(${JSON.stringify(work)}); console.log(m.resolveDefaultBranch()); });`,
  );
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'custom-branch');
});

test('assert-main-at-origin: an uncommitted defaultBranch edit is ignored where HEAD has a house.json (#1006)', () => {
  const { work } = makeRepoWithOrigin('main');
  commitFile(work, 'house.json', JSON.stringify({ defaultBranch: 'main' }));
  writeFileSync(join(work, 'house.json'), JSON.stringify({ defaultBranch: 'feature/x' }));
  const edited = runGuard(work, 'console.log(m.resolveDefaultBranch())');
  assert.equal(edited.stdout.trim(), 'main', edited.stderr);
  commitFile(work, 'house.json', '{}');
  writeFileSync(join(work, 'house.json'), JSON.stringify({ defaultBranch: 'feature/x' }));
  const unnamed = runGuard(work, 'console.log(m.resolveDefaultBranch())');
  assert.equal(unnamed.stdout.trim(), 'main', 'a committed file that names no branch still outranks the edit');
});

test('assert-main-at-origin: a branch name never reaches a shell (#1006)', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = runGuard(work, "m.assertMainAtOrigin('t', { branch: 'main; touch pwned; echo ' })");
  assert.equal(res.status, 1);
  assert.equal(existsSync(join(work, 'pwned')), false);
});

test('assert-main-at-origin: resolveDefaultBranch autodetects the local main/master when house.json and DEPLOY_BRANCH are both absent', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => { process.chdir(${JSON.stringify(work)}); console.log(m.resolveDefaultBranch()); });`,
  );
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'main');
});

test('assert-main-at-origin: assertMainAtOrigin passes on the default branch at origin with a clean tree', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => { process.chdir(${JSON.stringify(work)}); m.assertMainAtOrigin('t'); console.log('OK'); });`,
  );
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /OK/);
});

test('assert-main-at-origin: allowedDirty lets a listed file through, staged or not, and nothing else', () => {
  const { work } = makeRepoWithOrigin('main');
  writeFileSync(join(work, 'notes.txt'), 'one\n');
  writeFileSync(join(work, 'other.txt'), 'one\n');
  execFileSync('git', ['-C', work, 'add', 'notes.txt', 'other.txt']);
  execFileSync('git', ['-C', work, 'commit', '-q', '-m', 'add']);
  execFileSync('git', ['-C', work, 'push', '-q', 'origin', 'main']);
  const run = () => runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => { process.chdir(${JSON.stringify(work)}); m.assertMainAtOrigin('t', { allowedDirty: ['notes.txt'] }); console.log('OK'); });`,
  );
  writeFileSync(join(work, 'notes.txt'), 'two\n');
  const unstaged = run();
  assert.equal(unstaged.status, 0, unstaged.stderr);
  execFileSync('git', ['-C', work, 'add', 'notes.txt']);
  assert.equal(run().status, 0);
  writeFileSync(join(work, 'other.txt'), 'two\n');
  const other = run();
  assert.equal(other.status, 1);
  assert.match(other.stderr, /^ {3}M other\.txt$/m);
});

test('assert-main-at-origin: a git config that hides untracked files does not hide them from the guard', () => {
  const { work } = makeRepoWithOrigin('main');
  git(work, 'config', 'status.showUntrackedFiles', 'no');
  writeFileSync(join(work, 'new.txt'), 'untracked\n');
  const res = runGuard(work, "m.assertMainAtOrigin('deploy'); console.log('OK')");
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, /^ {2}\?\? new\.txt$/m);
  const allowed = runGuard(work, "m.assertMainAtOrigin('deploy', { allowUntracked: true }); console.log('OK')");
  assert.equal(allowed.status, 0, allowed.stderr);
});

/** A second clean checkout of `work`'s origin, on main at the same commit. */
function cleanTwin({ base, origin }) {
  const twin = join(base, 'twin');
  execFileSync('git', ['clone', '-q', '-b', 'main', origin, twin]);
  return twin;
}

// Each variable makes git answer about something other than the checkout the deploy runs in.
for (const [name, redirect] of [
  ['GIT_DIR and GIT_WORK_TREE', (work, twin) => {
    writeFileSync(join(work, 'new.txt'), 'untracked\n');
    return { GIT_DIR: join(twin, '.git'), GIT_WORK_TREE: twin };
  }],
  ['GIT_COMMON_DIR', (work, twin) => {
    writeFileSync(join(work, 'new.txt'), 'untracked\n');
    writeFileSync(join(twin, '.git', 'info', 'exclude'), 'new.txt\n');
    return { GIT_COMMON_DIR: join(twin, '.git') };
  }],
  ['GIT_INDEX_FILE', (work, twin) => {
    const index = join(twin, 'other-index');
    copyFileSync(join(work, '.git', 'index'), index);
    execFileSync('git', ['-C', work, 'update-index', '--assume-unchanged', 'f'], { env: { ...process.env, GIT_INDEX_FILE: index } });
    writeFileSync(join(work, 'f'), 'edited\n');
    return { GIT_INDEX_FILE: index };
  }],
]) {
  test(`assert-main-at-origin: ${name} naming a clean state does not pass a dirty checkout`, () => {
    const repo = makeRepoWithOrigin('main');
    const env = redirect(repo.work, cleanTwin(repo));
    const res = runGuard(repo.work, "m.assertMainAtOrigin('deploy'); console.log('OK')", env);
    assert.equal(res.status, 1, res.stdout);
    assert.match(res.stderr, /working tree has uncommitted changes:[^]*(new\.txt| M f)$/m);
  });
}

test('assert-main-at-origin: checkoutEnv drops what picks a repository or index, and nothing else', async () => {
  const { checkoutEnv } = await import(ASSERT_MAIN_URL);
  const config = ['GIT', 'CONFIG', 'COUNT'].join('_');
  const kept = { PATH: '/bin', GIT_SSH_COMMAND: 'ssh -i key', [config]: '1' };
  const picks = { GIT_DIR: 'a', GIT_WORK_TREE: 'b', GIT_COMMON_DIR: 'c', GIT_INDEX_FILE: 'd' };
  assert.deepEqual(checkoutEnv({ ...kept, ...picks }), kept);
});

// `gh repo view` reads the repo through git; here the stand-in does the same, or fails so the guard does.
for (const [via, viewFails] of [['gh repo view', ''], ['git remote get-url', '1']]) {
  test(`deploy-guards: the slug from ${via} is this checkout's when GIT_DIR names another`, () => {
    const { work } = makeRepoWithOrigin('main');
    const { work: other } = makeRepoWithOrigin('main');
    git(work, 'remote', 'set-url', 'origin', 'https://github.com/acme/right.git');
    git(other, 'remote', 'set-url', 'origin', 'https://github.com/acme/wrong.git');
    const sha = commitFile(work, 'g', 'y\n');
    const dir = mktemp('house-fake-gh-');
    writeFileSync(join(dir, 'gh'), `#!/bin/sh
if [ "$1 $2" = "repo view" ]; then
  [ -n "$REPO_VIEW_FAILS" ] && exit 1
  git remote get-url origin | sed 's#.*github.com/##; s#[.]git$##'
  exit 0
fi
if [ "$2" = repos/acme/right/commits/${sha}/pulls ]; then
  echo '[{"number":1,"merged_at":"2026-01-01T00:00:00Z","base":{"ref":"main"}}]'
  exit 0
fi
echo "asked $2" >&2
exit 1
`, { mode: 0o755 });
    const res = runGuard(work, `m.assertPrProvenance('deploy', { sha: '${sha}', branch: 'main', retries: 0 }); console.log('OK')`, {
      PATH: `${dir}:${process.env.PATH}`, GIT_DIR: join(other, '.git'), REPO_VIEW_FAILS: viewFails,
    });
    assert.equal(res.status, 0, res.stderr);
  });
}

test('assert-main-at-origin: the wrong-branch refusal names the npm script, not a scripts/house path (#179)', () => {
  const { work } = makeRepoWithOrigin('main');
  execFileSync('git', ['-C', work, 'checkout', '-q', '-b', 'feature/x']);
  const res = runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => { process.chdir(${JSON.stringify(work)}); m.assertMainAtOrigin('deploy'); });`,
  );
  assert.equal(res.status, 1);
  assert.match(res.stderr, /must run from main at origin\/main/);
  assert.match(res.stderr, /^ +npm run deploy \.\.\.$/m);
  assert.doesNotMatch(res.stderr, /scripts\/house\//);
});

test('assert-main-at-origin: a clone behind origin that has not fetched is refused, with the pull to run (#1005)', () => {
  const { work, tip } = repoBehindOrigin();
  const res = runGuard(work, "m.assertMainAtOrigin('deploy')");
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, new RegExp(`origin: ${tip.slice(0, 8)}`));
  assert.match(res.stderr, /git pull --ff-only/);
  assert.doesNotMatch(res.stderr, /git push/);
});

test('assert-main-at-origin: a checkout ahead of origin is told to push, not to pull (#1005)', () => {
  const { work } = makeRepoWithOrigin('main');
  commitFile(work, 'g', 'y\n');
  const res = runGuard(work, "m.assertMainAtOrigin('deploy')");
  assert.equal(res.status, 1);
  assert.match(res.stderr, /git push origin main/);
  assert.doesNotMatch(res.stderr, /git pull/);
});

test('deploy guards: a remote tip that cannot be read refuses, says which way it failed, and names the override (#1005)', () => {
  const cases = {
    'origin is unreachable': { act: (r) => git(r.work, 'remote', 'set-url', 'origin', join(r.base, 'gone.git')), says: /could not read origin[^]*gone\.git/ },
    'origin has no such branch': { act: (r) => git(r.origin, 'update-ref', '-d', 'refs/heads/main'), says: /origin has no branch main/ },
    'only a longer ref ends in the name': {
      act: (r) => { git(r.origin, 'update-ref', 'refs/x/refs/heads/main', 'main'); git(r.origin, 'update-ref', '-d', 'refs/heads/main'); },
      says: /origin has no branch main/,
    },
  };
  for (const [what, { act, says }] of Object.entries(cases)) {
    const repo = makeRepoWithOrigin('main');
    act(repo);
    for (const guard of ['assertMainAtOrigin', 'assertCiGreen', 'assertPrProvenance']) {
      const res = runGuard(repo.work, `m.${guard}('deploy', { repo: 'o/r', retries: 0 })`, fakeGhEnv(greenEverywhere));
      assert.equal(res.status, 1, `${what}, ${guard}: ${res.stderr}`);
      assert.match(res.stderr, says, `${what}, ${guard}`);
      assert.match(res.stderr, /DEPLOY_FROM=any/, `${what}, ${guard}`);
    }
  }
});

test('assert-main-at-origin: remoteTipSha gives up on a remote that does not answer (#1005)', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => m.remoteTipSha('deploy', 'main', { timeoutMs: 300 }));`,
    { cwd: work, env: fakeGitEnv('exec sleep 20').env },
  );
  assert.equal(res.status, 1);
  assert.match(res.stderr, /did not answer within 0\.3s/);
});

test('deploy guards: all three share one lookup, which never prompts (#1005)', () => {
  const { work } = makeRepoWithOrigin('main');
  commitFile(work, 'g', 'y\n');
  git(work, 'push', '-q', 'origin', 'main');
  const { env, calls } = fakeGitEnv();
  const ghDir = fakeGhEnv(greenEverywhere).PATH.split(':')[0];
  const res = runGuard(
    work,
    "m.assertMainAtOrigin('t'); m.assertCiGreen('t', { repo: 'o/r' }); m.assertPrProvenance('t', { repo: 'o/r' })",
    { PATH: `${ghDir}:${env.PATH}` },
  );
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(calls(), ['ls-remote --exit-code origin refs/heads/main prompt=0']);
});

test('deploy guards: assertCiGreen and assertPrProvenance judge the remote tip, not the last fetched one (#1005)', () => {
  const { work, origin, tip } = repoBehindOrigin();
  // By path, so the objects arrive and origin/main stays where the last fetch left it.
  git(work, 'fetch', '-q', origin, 'main');
  // Only the remote tip has an answer; asking about any other commit fails.
  const env = fakeGhEnv({ [`/commits/${tip}/check-runs`]: { check_runs: [okRun] }, [`/commits/${tip}/pulls`]: [mergedPr] });
  for (const guard of ['assertCiGreen', 'assertPrProvenance']) {
    const res = runGuard(work, `m.${guard}('t', { repo: 'o/r', retries: 0 })`, env);
    assert.equal(res.status, 0, `${guard}: ${res.stderr}`);
  }
});

test('deploy guards: an explicit sha asks the remote nothing (#1005)', () => {
  const { work } = makeRepoWithOrigin('main');
  const sha = commitFile(work, 'g', 'y\n');
  git(work, 'remote', 'remove', 'origin');
  for (const guard of ['assertCiGreen', 'assertPrProvenance']) {
    const res = runGuard(work, `m.${guard}('t', { repo: 'o/r', sha: '${sha}', retries: 0 })`, fakeGhEnv(greenEverywhere));
    assert.equal(res.status, 0, `${guard}: ${res.stderr}`);
  }
});

test('assert-main-at-origin: DEPLOY_FROM=any without DEPLOY_FROM_REASON proceeds and prints a plain notice', () => {
  const { work } = makeRepoWithOrigin('main');
  execFileSync('git', ['-C', work, 'checkout', '-q', '-b', 'feature/x']);
  const res = runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => { process.chdir(${JSON.stringify(work)}); m.assertMainAtOrigin('t'); console.log('OK'); });`,
    { env: { DEPLOY_FROM: 'any', DEPLOY_FROM_REASON: '' } },
  );
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /OK/);
  assert.match(res.stderr, /guard bypassed \(DEPLOY_FROM=any\), no reason given/);
});

test('assert-main-at-origin: DEPLOY_FROM=any with a reason bypasses the check and prints the reason', () => {
  const { work } = makeRepoWithOrigin('main');
  execFileSync('git', ['-C', work, 'checkout', '-q', '-b', 'feature/x']);
  const res = runNode(
    `import(${JSON.stringify(ASSERT_MAIN_URL)}).then((m) => { process.chdir(${JSON.stringify(work)}); m.assertMainAtOrigin('t'); console.log('OK'); });`,
    { env: { DEPLOY_FROM: 'any', DEPLOY_FROM_REASON: 'testing the escape hatch' } },
  );
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /OK/);
  assert.match(res.stderr, /testing the escape hatch/);
});

/**
 * A fake `gh` on PATH: `answers` maps an api path suffix to a JSON body; any other path exits 1.
 * A suffix whose value is `{ sequence: [...] }` answers each successive call with the next body
 * (the last one repeats), counting calls in a file so the answers survive separate gh processes.
 * A plain `/check-runs` body is paged as GitHub pages it: `per_page` 30 unless asked, 100 at most,
 * `page`, and a `total_count` (the list's length unless the body names one). Each run without an
 * `id` gets one. A `sequence` body is sent as written.
 */
function fakeGhEnv(answers) {
  const dir = mktemp('house-fake-gh-');
  const script = `#!/usr/bin/env node
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const answers = ${JSON.stringify(answers)};
const [p, query] = process.argv[3].split('?');
for (const [suffix, body] of Object.entries(answers)) {
  if (!p.endsWith(suffix)) continue;
  let out = body;
  if (p.endsWith('/check-runs') && body.check_runs) {
    const params = new URLSearchParams(query);
    const size = Math.min(Number(params.get('per_page') || 30), 100);
    const start = (Number(params.get('page') || 1) - 1) * size;
    const all = body.check_runs.map((run, i) => ({ id: i + 1, ...run }));
    const total = 'total_count' in body ? body.total_count : all.length;
    out = { total_count: total, check_runs: all.slice(start, start + size) };
  }
  if (body && Array.isArray(body.sequence)) {
    const counter = ${JSON.stringify(join(dir, 'count-'))} + encodeURIComponent(suffix);
    const n = existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0;
    writeFileSync(counter, String(n + 1));
    out = body.sequence[Math.min(n, body.sequence.length - 1)];
  }
  // Not process.stdout.write: exit() would drop what the pipe has not taken yet.
  writeFileSync(1, JSON.stringify(out));
  process.exit(0);
}
process.stderr.write('HTTP 403: Upgrade to GitHub Pro');
process.exit(1);
`;
  writeFileSync(join(dir, 'gh'), script, { mode: 0o755 });
  return { PATH: `${dir}:${process.env.PATH}` };
}

/** Commits `files` (path to body), directories made as needed, and returns the new HEAD. */
function commitFiles(dir, files) {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
    git(dir, 'add', path);
  }
  git(dir, 'commit', '-q', '-m', `add ${Object.keys(files).join(' ')}`);
  return git(dir, 'rev-parse', 'HEAD');
}

// The retry delay is injected as 0 so no test waits real seconds; the production default is ~30 s in total.
function provenance(cwd, sha, answers, opts = {}) {
  const guardOpts = { sha, branch: 'main', repo: 'o/r', retryDelayMs: 0, ...opts };
  return runGuard(cwd, `m.assertPrProvenance('t', ${JSON.stringify(guardOpts)}); console.log('OK')`, fakeGhEnv(answers));
}

/** `answers` for a commit on top of the root one, in a repo of its own. */
function runProvenance(answers, opts = {}) {
  const { work } = makeRepoWithOrigin('main');
  return provenance(work, commitFile(work, 'g', 'y\n'), answers, opts);
}

test('deploy-guards: assertPrProvenance checks the PR whatever the remote requires (#1006)', () => {
  const protection = {
    'branch protection': { '/branches/main/protection': { required_pull_request_reviews: {} } },
    'a ruleset': { '/rules/branches/main': [{ type: 'pull_request' }] },
    'neither, or unavailable': {},
  };
  for (const [what, answers] of Object.entries(protection)) {
    const refused = runProvenance({ ...answers, '/pulls': [] });
    assert.equal(refused.status, 1, what);
    assert.match(refused.stderr, /does not belong to a merged pull request/, what);
    const passed = runProvenance({ ...answers, '/pulls': [mergedPr] });
    assert.equal(passed.status, 0, `${what}: ${passed.stderr}`);
  }
});

test('deploy-guards: assertPrProvenance refuses a tip whose PR was merged into another branch, naming both (#1006)', () => {
  const res = runProvenance({ '/pulls': [{ ...mergedPr, number: 5, base: { ref: 'side' } }] });
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, /PR #5 was merged into side, not main/);
  const both = runProvenance({ '/pulls': [{ ...mergedPr, number: 5, base: { ref: 'side' } }, mergedPr] });
  assert.equal(both.status, 0, both.stderr);
});

test('deploy-guards: assertPrProvenance waits for a fresh merge to register, then passes (#859)', () => {
  const res = runProvenance({ '/pulls': { sequence: [[], [], [mergedPr]] } });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /no merged pull request yet, retrying/);
});

test('deploy-guards: assertPrProvenance still refuses when the answer stays empty, and says a fresh merge can take a moment (#859)', () => {
  const res = runProvenance({ '/pulls': [] }, { retries: 2, retryDelayMs: 10 });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /does not belong to a merged pull request/);
  assert.match(res.stderr, /a fresh merge can take a moment to register/);
  assert.match(res.stderr, /after 3 checks/);
  assert.match(res.stderr, /DEPLOY_FROM=any/);
});

test('deploy-guards: assertPrProvenance does not retry a failed lookup (#859)', () => {
  // No /pulls answer: the fake gh exits 1, which must refuse at once as before.
  const res = runProvenance({}, { retries: 5, retryDelayMs: 1000 });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /`gh api` failed while checking PR provenance/);
  assert.doesNotMatch(res.stderr, /retrying/);
});

// A tip that touches only carveOuts paths needs no pull request of its own.

/** A repo whose base commit, the one a pull request merged, holds house.json with `carveOuts`. */
function carveRepo(carveOuts = ['docs/*', 'notes.md'], files = {}) {
  const repo = makeRepoWithOrigin('main');
  const house = carveOuts === null ? {} : { carveOuts };
  const merged = commitFiles(repo.work, { 'house.json': JSON.stringify(house), 'src/app.js': 'one\n', ...files });
  return { ...repo, merged };
}

/** Runs the guard on `tip` where only the commits in `merged` belong to a merged pull request. */
function judge(work, tip, merged, opts = { retries: 0 }) {
  const answers = Object.fromEntries(merged.map((sha) => [`/commits/${sha}/pulls`, [mergedPr]]));
  return provenance(work, tip, { ...answers, '/pulls': [] }, opts);
}

const refusal = (sha) => new RegExp(`refuses: ${sha.slice(0, 8)} does not belong to a merged pull request`);
const passedOver = (n, sha) => new RegExp(`passed over ${n} commit\\(s\\) that touch only carveOuts paths; judging ${sha.slice(0, 8)}`);

test('deploy-guards: assertPrProvenance passes over carve-out commits to the merged pull request below, without waiting for theirs (#1083)', () => {
  const { work, merged } = carveRepo();
  const one = commitFiles(work, { 'docs/a.md': '1\n' });
  const first = judge(work, one, [merged], { retries: 3 });
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stderr, passedOver(1, merged));
  assert.doesNotMatch(first.stderr, /retrying/);
  commitFiles(work, { 'notes.md': '2\n' });
  const three = judge(work, commitFiles(work, { 'docs/deep/er/b.md': '3\n', 'notes.md': '3\n' }), [merged]);
  assert.equal(three.status, 0, three.stderr);
  assert.match(three.stderr, passedOver(3, merged));
});

test('deploy-guards: assertPrProvenance refuses a direct push that is not all carve-out paths, or sits under carve-out commits (#1083)', () => {
  const cases = {
    'an ordinary direct push': (work) => [commitFiles(work, { 'src/app.js': 'two\n' })],
    'a mixed commit': (work) => [commitFiles(work, { 'docs/a.md': '1\n', 'src/app.js': 'two\n' })],
    'a commit that changes nothing': (work) => {
      git(work, 'commit', '--allow-empty', '-q', '-m', 'empty');
      return [git(work, 'rev-parse', 'HEAD')];
    },
    'a carve-out commit on top of one': (work) => [commitFiles(work, { 'src/app.js': 'two\n' }), commitFiles(work, { 'docs/a.md': '1\n' })],
    // Renames are off: the move out of src/ is a change to src/ too.
    'a move out of a path no glob matches': (work) => {
      mkdirSync(join(work, 'docs'));
      git(work, 'mv', 'src/app.js', 'docs/app.js');
      git(work, 'commit', '-q', '-m', 'move');
      return [git(work, 'rev-parse', 'HEAD')];
    },
  };
  for (const [what, push] of Object.entries(cases)) {
    const { work, merged } = carveRepo();
    const [direct, tip = direct] = push(work);
    const res = judge(work, tip, [merged]);
    assert.equal(res.status, 1, `${what}: ${res.stderr}`);
    assert.match(res.stderr, refusal(direct), what);
  }
});

// The list that judges a commit is its first parent's, or a direct push could widen it and excuse itself.
test('deploy-guards: assertPrProvenance refuses a direct push that widens carveOuts, and what follows it (#1083)', () => {
  const { work, merged } = carveRepo();
  const widen = commitFiles(work, { 'house.json': JSON.stringify({ carveOuts: ['docs/*', 'src/*', 'house.json'] }) });
  const alone = judge(work, widen, [merged]);
  assert.equal(alone.status, 1, alone.stderr);
  assert.match(alone.stderr, refusal(widen));
  const after = judge(work, commitFiles(work, { 'src/app.js': 'two\n' }), [merged]);
  assert.equal(after.status, 1, after.stderr);
  assert.match(after.stderr, passedOver(1, widen));
  assert.match(after.stderr, refusal(widen));
});

// A merge can match its first parent but for carve-out paths and still drop what its second parent holds.
test('deploy-guards: assertPrProvenance never passes over a merge commit (#1083)', () => {
  const { work, merged } = carveRepo();
  const later = commitFiles(work, { 'src/app.js': 'two\n' });
  git(work, 'checkout', '-q', '--detach', merged);
  const withDocs = commitFiles(work, { 'docs/a.md': '1\n' });
  const merge = git(work, 'commit-tree', `${withDocs}^{tree}`, '-p', merged, '-p', later, '-m', 'merge');
  const res = judge(work, merge, [merged, later]);
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, refusal(merge));
  git(work, 'checkout', '-q', '--detach', merge);
  const above = judge(work, commitFiles(work, { 'docs/b.md': '2\n' }), [merged, later]);
  assert.equal(above.status, 1, above.stderr);
  assert.match(above.stderr, passedOver(1, merge));
  assert.match(above.stderr, refusal(merge));
  const own = judge(work, merge, [merge]);
  assert.equal(own.status, 0, own.stderr);
});

test('deploy-guards: assertPrProvenance reads file names whole, and gives none of them to a shell (#1083)', () => {
  const { work, merged } = carveRepo(['docs/*']);
  const tip = commitFiles(work, { 'docs/a b': '1\n', 'docs/c\nd': '2\n', 'docs/$(touch pwned)': '3\n', 'docs/*': '4\n' });
  const res = judge(work, tip, [merged]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(existsSync(join(work, 'pwned')), false);
});

test('deploy-guards: assertPrProvenance judges the tip itself where no carveOuts can be read (#1083)', () => {
  const cases = {
    'house.json without carveOuts': null,
    'an empty list': [],
    'a list that is no list': 'docs/*',
  };
  for (const [what, carveOuts] of Object.entries(cases)) {
    const { work, merged } = carveRepo(carveOuts);
    const tip = commitFiles(work, { 'docs/a.md': '1\n' });
    const res = judge(work, tip, [merged]);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, refusal(tip), what);
    assert.doesNotMatch(res.stderr, /passed over/, what);
    const own = judge(work, tip, [tip]);
    assert.equal(own.status, 0, `${what}: ${own.stderr}`);
  }
  for (const [what, body] of [['no house.json', null], ['a house.json that is not JSON', '{']]) {
    const { work } = makeRepoWithOrigin('main');
    const base = commitFiles(work, body === null ? { g: 'y\n' } : { 'house.json': body });
    const tip = commitFiles(work, { 'docs/a.md': '1\n' });
    const res = judge(work, tip, [base]);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, refusal(tip), what);
  }
});

test('deploy-guards: assertPrProvenance reads the commit as pushed, whatever git is told to show in its place (#1083)', () => {
  const { work, merged } = carveRepo();
  const direct = commitFiles(work, { 'src/app.js': 'two\n' });
  git(work, 'checkout', '-q', '--detach', merged);
  git(work, 'replace', direct, commitFiles(work, { 'docs/a.md': '1\n' }));
  const res = judge(work, direct, [merged]);
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, refusal(direct));
});

test('deploy-guards: assertPrProvenance sees a submodule change that .gitmodules tells git to ignore (#1083)', () => {
  const ignored = '[submodule "lib"]\n\tpath = lib\n\turl = ./lib\n\tignore = all\n';
  const { work, merged } = carveRepo(['docs/*'], { '.gitmodules': ignored });
  const bump = (digit) => git(work, 'update-index', '--add', '--cacheinfo', `160000,${digit.repeat(40)},lib`);
  bump('1');
  git(work, 'commit', '-q', '-m', 'add lib');
  const added = git(work, 'rev-parse', 'HEAD');
  bump('2');
  mkdirSync(join(work, 'docs'));
  writeFileSync(join(work, 'docs/a.md'), '1\n');
  git(work, 'add', 'docs/a.md');
  git(work, 'commit', '-q', '-m', 'bump lib');
  const tip = git(work, 'rev-parse', 'HEAD');
  const res = judge(work, tip, [merged, added]);
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, refusal(tip));
});

test('deploy-guards: assertPrProvenance refuses where git lacks a commit it must read, with the fetch to run (#1083)', () => {
  const { base, work, origin } = carveRepo();
  const tip = commitFiles(work, { 'docs/a.md': '1\n' });
  git(work, 'push', '-q', 'origin', 'main');
  const shallow = join(base, 'shallow');
  execFileSync('git', ['clone', '-q', '--depth', '1', '-b', 'main', pathToFileURL(origin).href, shallow]);
  const cut = judge(shallow, tip, [tip]);
  assert.equal(cut.status, 1, cut.stdout);
  assert.match(cut.stderr, /git does not have[^]*git fetch --unshallow origin/);
  assert.match(cut.stderr, /DEPLOY_FROM=any/);

  const behind = repoBehindOrigin();
  const unfetched = judge(behind.work, behind.tip, [behind.tip]);
  assert.equal(unfetched.status, 1, unfetched.stdout);
  assert.match(unfetched.stderr, /git does not have[^]*git fetch origin main/);
});

test('deploy-guards: assertPrProvenance refuses a commit with no parent, saying why (#1083)', () => {
  const { work } = makeRepoWithOrigin('main');
  const root = git(work, 'rev-parse', 'HEAD');
  const res = judge(work, root, [root]);
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, /has no parent[^]*through a pull request/);
});

const TIP = 'abcdef1234567890';
const HEAD = '1234567890abcdef';
const mergedPr = { number: 7, merged_at: '2026-01-01T00:00:00Z', merge_commit_sha: TIP, head: { sha: HEAD }, base: { ref: 'main' } };
const okRun = { name: 'ci', conclusion: 'success' };
// Answers for any commit, so only the tip lookup can make a guard refuse.
const greenEverywhere = { '/check-runs': { check_runs: [okRun] }, '/pulls': [mergedPr] };

function runCiGreen(answers, { branch = 'main' } = {}) {
  return runNode(
    `import(process.env.GUARDS_URL).then((m) => { m.assertCiGreen('t', { sha: process.env.TIP_SHA, branch: process.env.TIP_BRANCH, repo: 'o/r' }); console.log('OK'); });`,
    { env: { ...fakeGhEnv(answers), GUARDS_URL: DEPLOY_GUARDS_URL, TIP_SHA: TIP, TIP_BRANCH: branch } },
  );
}

function ciAnswers({ tipRuns = [], pulls = [mergedPr], headRuns = [okRun], headTree = 'tree1', tipTree = 'tree1' } = {}) {
  return {
    [`/commits/${TIP}/check-runs`]: { check_runs: tipRuns },
    [`/commits/${TIP}/pulls`]: pulls,
    [`/commits/${HEAD}/check-runs`]: { check_runs: headRuns },
    [`/git/commits/${TIP}`]: { tree: { sha: tipTree } },
    [`/git/commits/${HEAD}`]: { tree: { sha: headTree } },
  };
}

test('deploy-guards: assertCiGreen certifies a zero-run tip by the merged PR head when the trees match', () => {
  const res = runCiGreen(ciAnswers());
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /tip has no check runs; certified by PR #7 head 12345678, same tree/);
});

test('deploy-guards: assertCiGreen refuses a zero-run tip whose tree differs from the PR head, naming both shas', () => {
  const res = runCiGreen(ciAnswers({ headTree: 'tree2' }));
  assert.equal(res.status, 1);
  assert.match(res.stderr, /abcdef12/);
  assert.match(res.stderr, /12345678/);
  assert.match(res.stderr, /tree/);
});

test('deploy-guards: assertCiGreen refuses a zero-run tip when the PR head has zero runs or a failure', () => {
  const none = runCiGreen(ciAnswers({ headRuns: [] }));
  assert.equal(none.status, 1);
  assert.match(none.stderr, /head 12345678 has zero CI check runs too/);
  assert.match(none.stderr, /gh workflow run <workflow file> --ref main/, 'names the command that starts CI (#985)');
  const failed = runCiGreen(ciAnswers({ headRuns: [okRun, { name: 'test', conclusion: 'failure' }] }));
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /test: failure/);
  assert.doesNotMatch(failed.stderr, /gh workflow run/, 'a head that ran and failed needs no new run');
});

test('deploy-guards: assertCiGreen refuses a zero-run tip with no merged PR whose merge commit is the tip', () => {
  const noPulls = runCiGreen(ciAnswers({ pulls: [] }));
  assert.equal(noPulls.status, 1);
  assert.match(noPulls.stderr, /zero CI check runs/);
  const otherMerge = runCiGreen(ciAnswers({ pulls: [{ ...mergedPr, merge_commit_sha: 'ffffffff' }] }));
  assert.equal(otherMerge.status, 1);
  const unmerged = runCiGreen(ciAnswers({ pulls: [{ ...mergedPr, merged_at: null }] }));
  assert.equal(unmerged.status, 1);
});

test('deploy-guards: a zero-run refusal names the command that starts CI before the one that watches it (#969)', () => {
  const cases = {
    'different tree': ciAnswers({ headTree: 'tree2' }),
    'no merged PR': ciAnswers({ pulls: [] }),
  };
  for (const [what, answers] of Object.entries(cases)) {
    const res = runCiGreen(answers, { branch: 'trunk' });
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /gh workflow run <workflow file> --ref trunk\n\s+gh run watch\n/, what);
    assert.match(res.stderr, /workflow_dispatch/, what);
  }
  assert.match(runCiGreen(cases['no merged PR']).stderr, /push run/, 'a push run may still be coming');
});

test('deploy-guards: assertCiGreen still passes on a green tip without asking for the PR', () => {
  const res = runCiGreen({ [`/commits/${TIP}/check-runs`]: { check_runs: [okRun] } });
  assert.equal(res.status, 0, res.stderr);
});

// #935: GitHub answers check runs a page at a time, so a failure can sit on a
// later page.
const lateFailure = [...Array(100).fill(okRun), { name: 'late', conclusion: 'failure' }];

test('deploy-guards: assertCiGreen refuses a failed run past the first page, on the tip and on the PR head (#935)', () => {
  const cases = {
    'on the tip': ciAnswers({ tipRuns: lateFailure }),
    'on the PR head': ciAnswers({ headRuns: lateFailure }),
  };
  for (const [what, answers] of Object.entries(cases)) {
    const res = runCiGreen(answers);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /late: failure/, what);
  }
});

test('deploy-guards: assertCiGreen passes a tip whose pages are all green (#935)', () => {
  const res = runCiGreen({ [`/commits/${TIP}/check-runs`]: { check_runs: Array(250).fill(okRun) } });
  assert.equal(res.status, 0, res.stderr);
});

test('deploy-guards: assertCiGreen reads a page of check runs larger than 1 MB (#935)', () => {
  const longRun = { ...okRun, output: { text: 'x'.repeat(30_000) } };
  const res = runCiGreen({ [`/commits/${TIP}/check-runs`]: { check_runs: Array(50).fill(longRun) } });
  assert.equal(res.status, 0, res.stderr);
});

test('deploy-guards: assertCiGreen refuses when the distinct runs read do not number total_count (#935)', () => {
  const firstPage = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, ...okRun }));
  const cases = {
    'a higher total_count': { total_count: 2, check_runs: [okRun] },
    'a lower total_count': { total_count: 0, check_runs: [okRun] },
    'a non-numeric total_count': { total_count: '1', check_runs: [okRun] },
    'no total_count': { sequence: [{ check_runs: [{ id: 1, ...okRun }] }] },
    'a repeated page': { sequence: [{ total_count: 200, check_runs: firstPage }] },
  };
  for (const [what, body] of Object.entries(cases)) {
    const res = runCiGreen({ [`/commits/${TIP}/check-runs`]: body });
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /could not read every check run/, what);
  }
});

// #933: the check run of a Dependabot update job sits on the default branch's
// tip but checks nothing about the commit. Its workflow run's path says what it
// is; the check run's name alone could come from any workflow.
const DEPENDABOT_PATH = 'dynamic/dependabot/dependabot-updates';
const dependabotRun = (conclusion, id = 111) => ({
  name: 'Dependabot',
  conclusion,
  app: { slug: 'github-actions' },
  details_url: `https://github.com/o/r/actions/runs/${id}/job/222`,
});
const workflowRun = (path, id = 111) => ({ [`/actions/runs/${id}`]: { event: 'dynamic', path } });

test('deploy-guards: assertCiGreen leaves a failed or pending Dependabot update job out of the count (#933)', () => {
  for (const conclusion of ['failure', null]) {
    const res = runCiGreen({ ...ciAnswers({ tipRuns: [okRun, dependabotRun(conclusion)] }), ...workflowRun(DEPENDABOT_PATH) });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stderr, /left out 1 Dependabot update job/);
  }
});

test('deploy-guards: assertCiGreen certifies a tip whose only runs are Dependabot update jobs by the merged PR head (#933)', () => {
  const res = runCiGreen({
    ...ciAnswers({ tipRuns: [dependabotRun('failure'), dependabotRun('success', 333)] }),
    ...workflowRun(DEPENDABOT_PATH),
    ...workflowRun(DEPENDABOT_PATH, 333),
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /left out 2 Dependabot update job/);
  assert.match(res.stderr, /certified by PR #7/);
});

test('deploy-guards: assertCiGreen leaves a Dependabot update job out of the PR head runs too (#933)', () => {
  const res = runCiGreen({ ...ciAnswers({ headRuns: [okRun, dependabotRun('failure')] }), ...workflowRun(DEPENDABOT_PATH) });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /certified by PR #7/);
});

test('deploy-guards: assertCiGreen still refuses a failed real check beside a Dependabot update job (#933)', () => {
  const res = runCiGreen({
    ...ciAnswers({ tipRuns: [{ name: 'test', conclusion: 'failure' }, dependabotRun('failure')] }),
    ...workflowRun(DEPENDABOT_PATH),
  });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /test: failure/);
  assert.doesNotMatch(res.stderr, /Dependabot: failure/);
});

test('deploy-guards: assertCiGreen counts a run named Dependabot unless its workflow path says it is an update job (#933)', () => {
  const cases = {
    'a workflow file in the repo': workflowRun('.github/workflows/dependabot.yml'),
    'another dynamic run': workflowRun('dynamic/github-code-scanning/codeql'),
    'a failed run lookup': {},
  };
  for (const [what, lookup] of Object.entries(cases)) {
    const res = runCiGreen({ ...ciAnswers({ tipRuns: [okRun, dependabotRun('failure')] }), ...lookup });
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /Dependabot: failure/, what);
  }
});

test('deploy-guards: assertCiGreen does not read a lone successful Dependabot update job as CI (#933)', () => {
  const only = { tipRuns: [dependabotRun('success')] };
  const badHead = runCiGreen({ ...ciAnswers({ ...only, headRuns: [{ name: 'test', conclusion: 'failure' }] }), ...workflowRun(DEPENDABOT_PATH) });
  assert.equal(badHead.status, 1, badHead.stderr);
  assert.match(badHead.stderr, /test: failure/);
});

test('deploy-guards: assertCiGreen certifies a lone successful Dependabot update job by a passing PR head (#933)', () => {
  const only = { tipRuns: [dependabotRun('success')] };
  const goodHead = runCiGreen({ ...ciAnswers(only), ...workflowRun(DEPENDABOT_PATH) });
  assert.equal(goodHead.status, 0, goodHead.stderr);
  assert.match(goodHead.stderr, /certified by PR #7/);
});

test('deploy-guards: assertCiGreen refuses when the only passing run is one it cannot identify (#933)', () => {
  const cases = {
    'alone on the tip': ciAnswers({ tipRuns: [dependabotRun('success')] }),
    'beside a failed update job': { ...ciAnswers({ tipRuns: [dependabotRun('failure'), dependabotRun('success', 333)] }), ...workflowRun(DEPENDABOT_PATH) },
    'alone on the PR head': ciAnswers({ headRuns: [dependabotRun('success')] }),
  };
  for (const [what, answers] of Object.entries(cases)) {
    const res = runCiGreen(answers);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /could not identify/, what);
  }
});

test('deploy-guards: assertCiGreen looks nothing up when a real run already passed beside a Dependabot one (#933)', () => {
  // An answered lookup would leave the run out and say so.
  const res = runCiGreen({ [`/commits/${TIP}/check-runs`]: { check_runs: [okRun, dependabotRun('success')] }, ...workflowRun(DEPENDABOT_PATH) });
  assert.equal(res.status, 0, res.stderr);
  assert.doesNotMatch(res.stderr, /left out/);
});

// #1054: GitHub's own check of .github/dependabot.yml, on every commit that
// changes the file. The shape is the one GitHub gave this repo's own commits.
const settingsRun = (conclusion = 'success') => ({
  name: '.github/dependabot.yml',
  conclusion,
  app: { slug: 'dependabot' },
  details_url: 'https://dependabot-api.githubapp.com',
});

test('deploy-guards: assertCiGreen does not read the check of dependabot.yml as CI, so a failing PR head refuses (#1054)', () => {
  const badHead = { headRuns: [{ name: 'test', conclusion: 'failure' }] };
  const cases = {
    'alone on the tip': ciAnswers({ ...badHead, tipRuns: [settingsRun()] }),
    'beside an update job': { ...ciAnswers({ ...badHead, tipRuns: [settingsRun(), dependabotRun('success')] }), ...workflowRun(DEPENDABOT_PATH) },
  };
  for (const [what, answers] of Object.entries(cases)) {
    const res = runCiGreen(answers);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /PR #7 head 12345678 is not CI-green/, what);
    assert.match(res.stderr, /left out 1 check\(s\) of the Dependabot settings file/, what);
  }
});

test('deploy-guards: assertCiGreen refuses a PR head whose only run is the check of dependabot.yml (#1054)', () => {
  const res = runCiGreen(ciAnswers({ headRuns: [settingsRun()] }));
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /head 12345678 has zero CI check runs too/);
});

test('deploy-guards: assertCiGreen still refuses an unidentified Dependabot run beside the check of dependabot.yml (#1054)', () => {
  const res = runCiGreen(ciAnswers({ tipRuns: [settingsRun(), dependabotRun('success')] }));
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /could not identify/);
});

test('deploy-guards: assertCiGreen counts a workflow job that only borrows the name .github/dependabot.yml (#1054)', () => {
  const borrowed = { ...settingsRun('failure'), app: { slug: 'github-actions' } };
  const res = runCiGreen(ciAnswers({ tipRuns: [okRun, borrowed] }));
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /\.github\/dependabot\.yml: failure/);
});

test('deploy-guards: assertCiGreen passes on real CI beside the check of dependabot.yml, passed or failed (#1054)', () => {
  for (const conclusion of ['success', 'failure', null]) {
    const cases = {
      'green tip': ciAnswers({ tipRuns: [okRun, settingsRun(conclusion)] }),
      'certified by the PR head': ciAnswers({ tipRuns: [settingsRun(conclusion)], headRuns: [okRun, settingsRun(conclusion)] }),
    };
    for (const [what, answers] of Object.entries(cases)) {
      const res = runCiGreen(answers);
      assert.equal(res.status, 0, `${what}, ${conclusion}: ${res.stderr}`);
    }
  }
});

// assertChecksPass runs a repo's own check commands. Each command here is a real child process.

/** A check command that runs `code` in node; `args` arrive as process.argv[1] on. */
const nodeCheck = (code, ...args) => [process.execPath, '-e', code, ...args];

/** Appends `mark` to the file `log`, then exits with `status`. */
const markCheck = (log, mark, status = 0) =>
  nodeCheck(`require('node:fs').appendFileSync(process.argv[1], '${mark}'); process.exit(${status})`, log);

function runChecks(cwd, commands, { opts = {}, env = {} } = {}) {
  return runGuard(cwd, `m.assertChecksPass('deploy', ${JSON.stringify(commands)}, ${JSON.stringify(opts)}); console.log('OK')`, env);
}

test('deploy-guards: assertChecksPass runs each check from the repo root, shows its output, and exits 0', () => {
  const { base, work } = makeRepoWithOrigin('main');
  commitFile(work, '.gitignore', 'out.log\n');
  mkdirSync(join(work, 'sub'));
  const cwdFile = join(base, 'cwd');
  const res = runChecks(join(work, 'sub'), [
    nodeCheck("require('node:fs').writeFileSync(process.argv[1], process.cwd()); console.log('from the check')", cwdFile),
    nodeCheck("require('node:fs').writeFileSync('out.log', 'an ignored file is no change')"),
  ]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /from the check[^]*OK/);
  assert.equal(readFileSync(cwdFile, 'utf8'), realpathSync(work));
  assert.match(res.stderr, /deploy: running .*writeFileSync/);
  assert.match(res.stderr, /deploy: 2 check command\(s\) passed/);
});

test('deploy-guards: assertChecksPass gives a check an allowlisted environment, CI=true, and no stdin', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const seen = join(base, 'env.json');
  const dump = nodeCheck(
    "const fs = require('node:fs'); fs.writeFileSync(process.argv[1], JSON.stringify({ env: process.env, nullStdin: fs.fstatSync(0).isCharacterDevice() }))",
    seen,
  );
  const res = runChecks(work, [dump], {
    opts: { passEnv: ['CHECK_WANTED', 'CHECK_NOT_SET'] },
    env: { DATABASE_URL: 'postgres://live', FAKE_API_TOKEN: 'secret', CHECK_WANTED: 'yes', TZ: 'UTC', CI: '' },
  });
  assert.equal(res.status, 0, res.stderr);
  const { env, nullStdin } = JSON.parse(readFileSync(seen, 'utf8'));
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(env.FAKE_API_TOKEN, undefined);
  assert.equal(env.PATH, process.env.PATH);
  assert.equal(env.TZ, 'UTC');
  assert.equal(env.CHECK_WANTED, 'yes');
  assert.equal('CHECK_NOT_SET' in env, false);
  assert.equal(env.CI, 'true');
  assert.equal(nullStdin, true);
});

test('deploy-guards: assertChecksPass runs checks in order and stops at the first that fails', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const log = join(base, 'log');
  const res = runChecks(work, [markCheck(log, 'a'), markCheck(log, 'b'), markCheck(log, 'c', 3), markCheck(log, 'd')]);
  assert.equal(res.status, 1, res.stdout);
  assert.equal(readFileSync(log, 'utf8'), 'abc');
  assert.doesNotMatch(res.stdout, /OK/);
});

test('deploy-guards: assertChecksPass names the failed command, how it failed, and the override', () => {
  const { work } = makeRepoWithOrigin('main');
  const cases = {
    'non-zero exit': { command: nodeCheck('process.exit(3)'), says: /refuses: check .*process\.exit\(3\).* exited with code 3\./ },
    'killed by a signal': { command: nodeCheck("process.kill(process.pid, 'SIGKILL')"), says: /refuses: check .*process\.kill.* was killed by SIGKILL\./ },
    'cannot be started': { command: ['no-such-check-program', 'x'], says: /refuses: check `no-such-check-program x` could not be started \(ENOENT\)\./ },
  };
  for (const [what, { command, says }] of Object.entries(cases)) {
    const res = runChecks(work, [command]);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, says, what);
    assert.match(res.stderr, /passEnv: \['NAME'\]/, what);
    assert.match(res.stderr, /DEPLOY_FROM=any DEPLOY_FROM_REASON="<why>" npm run deploy/, what);
  }
});

test('deploy-guards: assertChecksPass refuses a malformed command list before running anything', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const log = join(base, 'log');
  const good = markCheck(log, 'a');
  const cases = {
    'no list': undefined,
    'an empty list': [],
    'a bare string': 'npm test',
    'a string entry': [good, 'npm test'],
    'an empty entry': [good, []],
    'an empty string': [good, ['npm', '']],
    'a non-string': [good, ['npm', 1]],
  };
  for (const [what, commands] of Object.entries(cases)) {
    const literal = commands === undefined ? 'undefined' : JSON.stringify(commands);
    const res = runGuard(work, `m.assertChecksPass('deploy', ${literal}); console.log('OK')`);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /assertChecksPass\('deploy', \[\['npm', 'test'\]/, what);
    assert.equal(existsSync(log), false, what);
  }
});

test('deploy-guards: assertChecksPass passes shell metacharacters to the program as written', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const out = join(base, 'arg');
  const arg = 'a; touch pwned && echo $HOME | cat > pwned `touch pwned`';
  const res = runChecks(work, [nodeCheck("require('node:fs').writeFileSync(process.argv[1], process.argv[2])", out, arg)]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readFileSync(out, 'utf8'), arg);
  assert.equal(existsSync(join(work, 'pwned')), false);
});

test('deploy-guards: assertChecksPass refuses when a check moves HEAD, showing before and after', () => {
  const { work } = makeRepoWithOrigin('main');
  const before = git(work, 'rev-parse', 'HEAD');
  const res = runChecks(work, [['git', 'commit', '--allow-empty', '-q', '-m', 'moved']]);
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, new RegExp(`HEAD: ${before} -> ${git(work, 'rev-parse', 'HEAD')}`));
  assert.match(res.stderr, /DEPLOY_FROM=any/);
});

test('deploy-guards: assertChecksPass refuses when a check leaves the tree changed, showing the status lines', () => {
  const cases = { 'a new file': ['new.txt', /^ {2}\?\? new\.txt$/m], 'a tracked file': ['f', /^ {3}M f$/m] };
  for (const [what, [file, line]] of Object.entries(cases)) {
    const { work } = makeRepoWithOrigin('main');
    const res = runChecks(work, [nodeCheck("require('node:fs').writeFileSync(process.argv[1], 'changed')", file)]);
    assert.equal(res.status, 1, what);
    assert.match(res.stderr, /changed the checkout/, what);
    assert.match(res.stderr, line, what);
    assert.match(res.stderr, /DEPLOY_FROM=any/, what);
  }
});

test('deploy-guards: assertChecksPass sees a new file where the git config hides untracked files', () => {
  const { work } = makeRepoWithOrigin('main');
  git(work, 'config', 'status.showUntrackedFiles', 'no');
  const res = runChecks(work, [nodeCheck("require('node:fs').writeFileSync('new.txt', 'changed')")]);
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, /^ {2}\?\? new\.txt$/m);
});

test('deploy-guards: assertChecksPass runs in its own checkout when GIT_DIR and GIT_WORK_TREE name another', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const other = makeRepoWithOrigin('main').work;
  const cwdFile = join(base, 'cwd');
  // passEnv hands them to the checks, which is the caller's choice, and never to the guard's own git.
  for (const passEnv of [[], ['GIT_DIR', 'GIT_WORK_TREE']]) {
    const res = runChecks(work, [nodeCheck("require('node:fs').writeFileSync(process.argv[1], process.cwd())", cwdFile)], {
      opts: { passEnv },
      env: { GIT_DIR: join(other, '.git'), GIT_WORK_TREE: other },
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(readFileSync(cwdFile, 'utf8'), realpathSync(work), `passEnv: ${passEnv}`);
  }
});

// Codex's Linux sandbox refuses a child process a stdin pipe (#1016).
test('deploy-guards: assertChecksPass asks for no stdin pipe, from git or from a check', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = runChecks(work, [nodeCheck('0')], {
    env: { NODE_OPTIONS: `--require=${join(ROOT, 'tests/check/fixtures/no-stdin-pipe.cjs')}` },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /OK/);
});

test('deploy-guards: assertChecksPass gives git none of the deploy variables, so NODE_DEBUG does not print them', () => {
  const { work } = makeRepoWithOrigin('main');
  const res = runChecks(work, [nodeCheck('0')], {
    opts: { passEnv: ['CHECK_WANTED'] },
    env: { NODE_DEBUG: 'child_process', FAKE_API_TOKEN: 'not-a-real-token', CHECK_WANTED: 'for-the-check-only' },
  });
  // No assertion here prints stderr: on a failure it holds this process's whole environment.
  assert.equal(res.status, 0);
  assert.ok(res.stderr.includes('rev-parse'), 'control: the git launches were printed');
  assert.ok(!res.stderr.includes('not-a-real-token'), 'a git launch printed a deploy variable');
});

/** assertMainAtOrigin, then `between`, then assertChecksPass with one check that writes `log`, all in one process. */
function runChain(work, log, between, env = {}) {
  const code = `m.assertMainAtOrigin('deploy'); ${between}; m.assertChecksPass('deploy', ${JSON.stringify([markCheck(log, 'a')])}); console.log('OK')`;
  return runGuard(work, code, env);
}

test('deploy-guards: assertChecksPass refuses a HEAD that moved since assertMainAtOrigin accepted it, before running a check', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const log = join(base, 'log');
  const accepted = git(work, 'rev-parse', 'HEAD');
  const commit = "process.getBuiltinModule('node:child_process').execFileSync('git', ['commit', '--allow-empty', '-q', '-m', 'another session'])";
  const res = runChain(work, log, commit);
  assert.equal(res.status, 1, res.stdout);
  const moved = git(work, 'rev-parse', 'HEAD');
  assert.match(res.stderr, new RegExp(`HEAD is ${moved}, not ${accepted}`));
  assert.match(res.stderr, /Run the deploy again/);
  assert.match(res.stderr, /DEPLOY_FROM=any/);
  assert.equal(existsSync(log), false);
});

test('deploy-guards: assertChecksPass passes after assertMainAtOrigin when HEAD stayed, or with nothing accepted', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const stayed = runChain(work, join(base, 'stayed'), '0');
  assert.equal(stayed.status, 0, stayed.stderr);
  // The override skips assertMainAtOrigin, so there is no accepted commit to compare with.
  const bypass = "process.env.DEPLOY_FROM = 'any'";
  const back = "delete process.env.DEPLOY_FROM";
  const code = `${bypass}; m.assertMainAtOrigin('deploy'); ${back}; m.assertChecksPass('deploy', ${JSON.stringify([nodeCheck('0')])})`;
  git(work, 'commit', '--allow-empty', '-q', '-m', 'not on origin');
  const res = runGuard(work, code);
  assert.equal(res.status, 0, res.stderr);
});

test('deploy-guards: DEPLOY_FROM=any skips assertChecksPass without running a check', () => {
  const { base, work } = makeRepoWithOrigin('main');
  const log = join(base, 'log');
  const res = runChecks(work, [markCheck(log, 'a', 1)], { env: { DEPLOY_FROM: 'any', DEPLOY_FROM_REASON: 'why not' } });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /guard bypassed \(DEPLOY_FROM=any\) — why not/);
  assert.equal(existsSync(log), false);
});
