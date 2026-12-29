/**
 * scripts/house/assert-main-at-origin.mjs
 *
 * Pre-flight check for scripts that push effects to a live system (a deploy,
 * an email send, a DB write). Aborts loudly if the current checkout isn't on
 * the repo's default branch at the commit origin holds now, with a clean tree.
 * Catches the "stale checkout" failure mode — running a live-effect script
 * from the wrong state ships stale or unintended content.
 *
 * The tip is asked of the remote (`git ls-remote`, which writes nothing), never
 * read from the local origin/<branch>, which is as old as the last fetch. When
 * the remote cannot be asked (offline, no access, no answer in 30 s, no such
 * branch) the guard refuses.
 *
 * Which branch is "the" branch is resolved in this order:
 *   1. house.json's `defaultBranch` as committed at HEAD. The file in the
 *      working tree counts only when HEAD has none, so an uncommitted edit
 *      cannot change what the guard accepts.
 *   2. the `DEPLOY_BRANCH` environment variable.
 *   3. autodetection: origin/HEAD's target if the local clone recorded one,
 *      else whichever of `main`/`master` exists locally (preferring `main`,
 *      the modern `git init` default), else `main`.
 *
 * Usage:
 *   import { assertMainAtOrigin } from './assert-main-at-origin.mjs';
 *   assertMainAtOrigin('deploy', { allowUntracked: true });
 *
 * Skip (rare; only when you know the state is right — a reason is
 * printed when given, a plain notice when not, so the bypass is visible after
 * the fact):
 *   DEPLOY_FROM=any DEPLOY_FROM_REASON="<why>" npm run deploy
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';

const ALWAYS_ALLOWED_DIRTY = [];
const REMOTE_TIMEOUT_MS = 30_000;

// A git hook or a wrapper script can leave these set, and each makes git answer
// about something other than the checkout this process runs in.
const REPO_SELECTORS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE'];

/**
 * checkoutEnv(env) — `env` without the variables that pick a repository or its
 * index, for every git call here and in deploy-guards.mjs. The rest stays: ssh
 * and credential settings reach origin, and GIT_CONFIG_* may carry safe.directory.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {NodeJS.ProcessEnv}
 */
export function checkoutEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !REPO_SELECTORS.includes(name)));
}

function git(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', env: checkoutEnv(), ...opts }).trim();
}

/** Whether a git command exits 0; its output is dropped. */
function gitOk(args) {
  try {
    git(args, { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function repoRoot() {
  try {
    return git(['rev-parse', '--show-toplevel']);
  } catch {
    return process.cwd();
  }
}

function readHouseJsonDefaultBranch() {
  try {
    let text;
    // --no-replace-objects: a replace ref changes what HEAD reads as with no commit.
    if (gitOk(['--no-replace-objects', 'rev-parse', '--verify', '--quiet', 'HEAD:house.json'])) {
      text = git(['--no-replace-objects', 'show', 'HEAD:house.json']);
    } else {
      const p = join(repoRoot(), 'house.json');
      if (!existsSync(p)) return null;
      text = readFileSync(p, 'utf8');
    }
    const parsed = JSON.parse(text);
    return typeof parsed.defaultBranch === 'string' && parsed.defaultBranch.trim()
      ? parsed.defaultBranch.trim()
      : null;
  } catch {
    // Missing, unreadable, or malformed house.json: fall through to the
    // next resolution step rather than fail a branch-name lookup.
    return null;
  }
}

function detectMainOrMaster() {
  try {
    const ref = git(['symbolic-ref', 'refs/remotes/origin/HEAD']); // e.g. refs/remotes/origin/main
    const branch = ref.split('/').pop();
    if (branch) return branch;
  } catch {
    // origin/HEAD isn't recorded locally (common unless something ran
    // `git remote set-head origin --auto`) — fall through to a local guess.
  }
  for (const candidate of ['main', 'master']) {
    if (gitOk(['show-ref', '--verify', '--quiet', `refs/heads/${candidate}`])) return candidate;
  }
  return 'main';
}

/** Resolve the repo's default/deploy branch name. See module header for order. */
export function resolveDefaultBranch() {
  return readHouseJsonDefaultBranch() ?? process.env.DEPLOY_BRANCH ?? detectMainOrMaster();
}

function escapeHatchLines(scriptName) {
  return [
    ``,
    `Override (rare; only when you know the state is right):`,
    `  DEPLOY_FROM=any DEPLOY_FROM_REASON="<why>" npm run ${scriptName}`,
  ];
}

/**
 * requireEscapeHatchReason(scriptName) — the single DEPLOY_FROM=any escape
 * hatch shared by every guard in this file and in deploy-guards.mjs. Returns
 * true (and prints the bypass + its reason to stderr, so it's auditable
 * after the fact) when the caller should skip its check entirely; returns
 * false when DEPLOY_FROM isn't 'any' and the caller should run its check
 * normally. A reason is printed when given; when it is empty a plain notice
 * says the override is in use, so the bypass is still visible after the fact.
 */
export function requireEscapeHatchReason(scriptName) {
  if (process.env.DEPLOY_FROM !== 'any') return false;
  const reason = (process.env.DEPLOY_FROM_REASON || '').trim();
  process.stderr.write(
    reason
      ? `\n⚠ ${scriptName}: guard bypassed (DEPLOY_FROM=any) — ${reason}\n\n`
      : `\n⚠ ${scriptName}: guard bypassed (DEPLOY_FROM=any), no reason given\n\n`,
  );
  return true;
}

const remoteTips = new Map();

/** The commit assertMainAtOrigin last accepted in this process; assertChecksPass compares HEAD with it. */
export let acceptedHeadSha = null;

/**
 * remoteTipSha(scriptName, branch) — the commit origin's <branch> points at
 * now, shared by every guard in this file and in deploy-guards.mjs and looked
 * up once per branch per process. Exits when it cannot be read: the local
 * origin/<branch> is no substitute, since a stale one is what the guards catch.
 *
 * @param {string} scriptName
 * @param {string} branch
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {string}
 */
export function remoteTipSha(scriptName, branch, { timeoutMs = REMOTE_TIMEOUT_MS } = {}) {
  const known = remoteTips.get(branch);
  if (known) return known;
  const ref = `refs/heads/${branch}`;
  let out = '';
  let why = `origin has no branch ${branch}`;
  let detail = [];
  try {
    out = git(['ls-remote', '--exit-code', 'origin', ref], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
      env: { ...checkoutEnv(), GIT_TERMINAL_PROMPT: '0' },
    });
  } catch (err) {
    if (err.code === 'ETIMEDOUT') {
      why = `origin did not answer within ${timeoutMs / 1000}s`;
    } else if (err.status !== 2) { // 2 is --exit-code's "no matching ref"
      why = 'could not read origin (offline, or no access)';
      detail = String(err.stderr || err.message).trim().split('\n').slice(0, 3);
    }
  }
  // ls-remote matches the end of a ref name, so refs/x/refs/heads/main can be listed too.
  const sha = out.split('\n').map((l) => l.split('\t')).find(([, name]) => name === ref)?.[0];
  if (!sha) {
    fail(scriptName, [
      `refuses: ${why}, so the tip of ${branch} is unknown.`,
      ``,
      ...detail.map((l) => `  ${l}`),
      `Check it with:  git ls-remote --exit-code origin ${ref}`,
      ...escapeHatchLines(scriptName),
    ]);
  }
  remoteTips.set(branch, sha);
  return sha;
}

/**
 * @param {string} scriptName  — used in error output, e.g. 'deploy'
 * @param {{ branch?: string, allowedDirty?: string[], allowUntracked?: boolean }} [opts]
 *   branch — override the resolved default branch (mostly for tests).
 *   allowUntracked — ignore untracked files while still rejecting
 *     wrong-branch, behind-origin, and tracked/staged modifications. A
 *     deploy that builds from committed source is unaffected by transient
 *     untracked artifacts.
 */
export function assertMainAtOrigin(scriptName, opts = {}) {
  if (requireEscapeHatchReason(scriptName)) return;

  const branch = opts.branch ?? resolveDefaultBranch();
  const headRef = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const headSha = git(['rev-parse', 'HEAD']);
  const originSha = remoteTipSha(scriptName, branch);

  if (headRef !== branch) {
    const repoName = basename(repoRoot());
    fail(scriptName, [
      `must run from ${branch} at origin/${branch}.`,
      ``,
      `  cwd:    ${process.cwd()}`,
      `  HEAD:   ${headSha.slice(0, 8)} (${headRef})`,
      `  origin: ${originSha.slice(0, 8)} (origin/${branch})`,
      ``,
      `Fix one of:`,
      `  (a) cd to your ${branch} checkout, then`,
      `      git checkout ${branch} && git pull --ff-only`,
      `  (b) Spin up a transient ${branch} worktree (outside the Bash sandbox only: inside it`,
      `      \`git worktree add\` fails read-only, so use (a)):`,
      `      git worktree add ../${repoName}-deploy ${branch}`,
      `      cd ../${repoName}-deploy`,
      `      ln -s ../${repoName}/node_modules node_modules`,
      `      npm run ${scriptName} ...`,
      `      cd .. && git -C ${repoName} worktree remove ${repoName}-deploy`,
      ...escapeHatchLines(scriptName),
    ]);
  }

  if (headSha !== originSha) {
    // Fails, so reads as not ahead, when this clone does not hold origin's commit yet.
    const ahead = gitOk(['merge-base', '--is-ancestor', originSha, 'HEAD']);
    fail(scriptName, [
      `${branch} HEAD does not match origin/${branch}.`,
      ``,
      `  HEAD:   ${headSha.slice(0, 8)}`,
      `  origin: ${originSha.slice(0, 8)}`,
      ``,
      ahead
        ? `HEAD is ahead of origin. Push it, then retry:  git push origin ${branch}`
        : `Update this checkout, then retry:  git pull --ff-only`,
    ]);
  }

  const allowed = new Set([...ALWAYS_ALLOWED_DIRTY, ...(opts.allowedDirty ?? [])]);
  // Not through git(), which trims: an unstaged edit's line starts with a space, and the path is at column 3.
  // The flag beats a git config that hides new files.
  const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { encoding: 'utf8', env: checkoutEnv() });
  const dirty = status
    .split('\n')
    .filter((l) => l.length > 0)
    .filter((l) => !(opts.allowUntracked && l.startsWith('??')))
    .filter((l) => !allowed.has(l.slice(3)));

  if (dirty.length > 0) {
    fail(scriptName, [
      `working tree has uncommitted changes:`,
      ``,
      ...dirty.map((l) => `  ${l}`),
      ``,
      `Stash or commit before running:`,
      `  git stash push -u -m "pre-deploy stash"`,
    ]);
  }
  acceptedHeadSha = headSha;
}

function fail(scriptName, lines) {
  process.stderr.write(`\nERROR: ${scriptName} ${lines[0]}\n`);
  for (const line of lines.slice(1)) process.stderr.write(`${line}\n`);
  process.stderr.write('\n');
  process.exit(1);
}
