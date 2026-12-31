/**
 * scripts/house/deploy-guards.mjs
 *
 * Shared pre-flight guards for any script that pushes effects to a live
 * system (a site deploy, a console/admin deploy, a broadcast send). Re-
 * exports assertMainAtOrigin (assert-main-at-origin.mjs) so callers have one
 * import, and adds two checks. assertPrProvenance judges the tip of the deploy
 * branch as origin holds it now (remoteTipSha in assert-main-at-origin.mjs),
 * unless the caller passes a sha; assertChecksPass judges the current
 * checkout. Every one honors the shared
 * DEPLOY_FROM=any escape hatch (see assert-main-at-origin.mjs) — a bypass
 * prints its reason (or a notice when none was given), so it's visible after
 * the fact:
 *
 *   assertChecksPass — the repo's own check commands, run here, must all exit
 *     0 and must leave HEAD and `git status` as they were. They get an
 *     allowlisted environment, not the deploy's. HEAD must also still be the
 *     commit assertMainAtOrigin accepted, when it ran in this process.
 *   assertPrProvenance — origin/<branch>'s tip commit must belong to a
 *     pull request merged into that branch; one merged into another branch
 *     does not count. Always checked, also where the remote requires a pull
 *     request, because an admin can bypass that requirement. Where the tip has
 *     none, commits that touch only house.json carveOuts paths, which may be
 *     pushed straight to the branch, are passed over unless they are merges,
 *     and the first commit that is not passed over must belong to one.
 *
 * Configure branch protection or a ruleset too where the plan offers it: it
 * stops a direct push before it lands, and this guard only refuses the deploy.
 * A private repo on a free GitHub plan has neither (both APIs refuse with a
 * 403 upgrade message), so there this guard is the only check.
 *
 * The repo slug used for the GitHub API calls is resolved automatically
 * (`gh repo view`, falling back to parsing `git remote get-url origin`) — it
 * is never hardcoded, so this file is safe to vendor into any repo as-is.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  acceptedHeadSha,
  assertMainAtOrigin,
  checkoutEnv,
  remoteTipSha,
  resolveDefaultBranch,
  requireEscapeHatchReason,
} from './assert-main-at-origin.mjs';

export { assertMainAtOrigin, resolveDefaultBranch };

function fail(scriptName, lines) {
  process.stderr.write(`\nERROR: ${scriptName} ${lines[0]}\n`);
  for (const line of lines.slice(1)) process.stderr.write(`${line}\n`);
  process.stderr.write('\n');
  process.exit(1);
}

function escapeHatchLines(scriptName) {
  return [``, `Override (rare; only when you know the state is right):`, `  DEPLOY_FROM=any DEPLOY_FROM_REASON="<why>" npm run ${scriptName}`];
}

/** Resolve `owner/repo` for the GitHub API calls below. No hardcoded slug. */
function resolveRepoSlug(scriptName) {
  try {
    return execFileSync('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], {
      encoding: 'utf8',
      env: checkoutEnv(), // gh asks git which repo this is
    }).trim();
  } catch {
    // gh not installed/authenticated, or not a GitHub remote — fall back to
    // parsing `origin`'s URL (handles both git@github.com:owner/repo.git and
    // https://github.com/owner/repo.git).
  }
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8', env: checkoutEnv() }).trim();
    const m = url.match(/github\.com[:/]([^/]+\/[^/]+?)(\.git)?$/);
    if (m) return m[1];
  } catch {
    // no origin remote at all
  }
  fail(scriptName, [
    `could not resolve a GitHub owner/repo slug (origin isn't a GitHub remote, or \`gh\` isn't available).`,
    ``,
    `Pass one explicitly via opts.repo, or fix \`gh repo view\` / \`git remote -v\`.`,
  ]);
  return undefined; // unreachable (fail() exits), keeps control-flow analysis honest
}

/** Block this thread for `ms` (the guards are synchronous). No-op for 0. */
function sleepMs(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Run `gh api <path>`, JSON-parsed. On any failure (missing gh, not authenticated, API error), fail closed. */
function ghApiJson(scriptName, apiPath, purpose) {
  try {
    // Node's default maxBuffer is 1 MB, which a commit in many pull requests can pass.
    return JSON.parse(execFileSync('gh', ['api', apiPath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  } catch (err) {
    const notInstalled = err.code === 'ENOENT';
    const detail = String(err.stderr || err.message || err)
      .trim()
      .split('\n')
      .slice(0, 3);
    fail(scriptName, [
      notInstalled
        ? `refuses: the GitHub CLI (gh) is not installed — can't check ${purpose}.`
        : `refuses: \`gh api\` failed while checking ${purpose} — is gh authenticated?`,
      ``,
      notInstalled ? `Install it:  brew install gh && gh auth login` : `Authenticate:  gh auth login`,
      ...detail,
      ...escapeHatchLines(scriptName),
    ]);
    throw err; // unreachable (fail() exits), keeps control-flow analysis honest
  }
}

/**
 * evaluatePrProvenance — given the pull requests GitHub associates with one
 * commit, decide whether that commit belongs to a merged PR. A commit can be
 * associated with multiple PRs (rebases, cherry-picks); any one merged entry
 * is enough. With `branch`, only a PR merged into that branch counts. Pure (no
 * network, no process exit) so it's directly testable with plain fixtures.
 *
 * @param {Array<{number?: number|null, merged_at?: string|null, base?: {ref?: string}|null}>} pulls
 * @param {string} [branch]
 * @returns {{ ok: boolean, mergedPulls: number[] }}
 */
export function evaluatePrProvenance(pulls = [], branch = undefined) {
  const merged = (pulls ?? []).filter((p) => p.merged_at != null && (branch === undefined || p.base?.ref === branch));
  return { ok: merged.length > 0, mergedPulls: merged.map((p) => p.number).filter((n) => n != null) };
}

// One bash `case` per path, as the git hooks match a carve-out, so `*` crosses
// `/`. Path and globs are arguments, never part of the script, and -p keeps
// BASH_ENV from changing how case matches.
const CASE_SCRIPT = 'path=$1; shift; for glob; do case "$path" in $glob) exit 0 ;; esac; done; exit 1';

// A name that is not UTF-8 arrives with U+FFFD for its bytes, and bash would
// judge that text, not the name, so it matches nothing.
const matchesCarveOut = (path, globs) =>
  globs.length > 0 && !path.includes('\uFFFD') && spawnSync('bash', ['-p', '-c', CASE_SCRIPT, 'bash', path, ...globs], { stdio: 'ignore' }).status === 0;

/**
 * The commit that must belong to a merged pull request for `sha`, which has none
 * of its own, to deploy: walking down first parents from it, the first that is a merge, changes nothing
 * against its parent, or changes a path no carveOuts glob matches. The globs are those
 * in house.json at that parent, so a push that widens the list cannot excuse
 * itself. The walk also stops at a commit with no parent, and where git cannot
 * read what the next step needs; `fetch` is then a fetch to try, and empty
 * otherwise.
 *
 * @returns {{ commit: string, fetch: string }}
 */
function commitNeedingPr(scriptName, sha, branch) {
  // --no-replace-objects: `git replace` changes what a commit reads as, with no push.
  const git = (...args) =>
    execFileSync('git', ['--no-replace-objects', ...args], {
      encoding: 'utf8',
      env: checkoutEnv(),
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  const fetchCommand = () => {
    try {
      if (git('rev-parse', '--is-shallow-repository').trim() === 'true') return 'git fetch --unshallow origin';
    } catch {
      // Not a repository: the plain fetch is still the first thing to try.
    }
    return `git fetch origin ${branch}`;
  };
  const carveOutsAt = (commit) => {
    try {
      const { carveOuts } = JSON.parse(git('cat-file', 'blob', `${commit}:house.json`));
      return Array.isArray(carveOuts) ? carveOuts.filter((g) => typeof g === 'string' && g !== '') : [];
    } catch {
      return []; // no house.json, or one that cannot be read: nothing qualifies
    }
  };

  let commit = sha;
  let passed = 0;
  let fetch = '';
  try {
    for (;;) {
      // The raw commit names its parent even where a shallow clone hides it.
      const header = git('cat-file', 'commit', commit).split('\n\n')[0];
      const [parent = '', ...mergedIn] = Array.from(header.matchAll(/^parent ([0-9a-fA-F]+)$/gm), (m) => m[1]);
      if (!parent) break;
      git('cat-file', 'commit', parent);
      const globs = carveOutsAt(parent);
      // --ignore-submodules=none: .gitmodules can otherwise hide a submodule's change.
      const paths = git('diff-tree', '-r', '-z', '--name-only', '--no-renames', '--ignore-submodules=none', parent, commit)
        .split('\0')
        .filter(Boolean);
      // A merge is never passed over: it can match its first parent but for
      // carve-out paths and still drop what the other parent holds.
      if (mergedIn.length > 0 || paths.length === 0 || !paths.every((path) => matchesCarveOut(path, globs))) break;
      commit = parent;
      passed += 1;
    }
  } catch {
    fetch = fetchCommand();
  }
  if (passed > 0) {
    process.stderr.write(`${scriptName}: passed over ${passed} commit(s) that touch only carveOuts paths; judging ${commit.slice(0, 8)} instead\n`);
  }
  return { commit, fetch };
}

/**
 * assertPrProvenance — require a commit (origin/<branch>'s tip by default) to
 * belong to a pull request merged into <branch>. Where it has none, the commit
 * commitNeedingPr finds, below any that touch only carveOuts paths, is asked
 * about instead.
 *
 * GitHub can take a few seconds after a squash merge to link the commit to its
 * pull request, so an answer with no merged pull request is asked again
 * (`retries` more times, `retryDelayMs` apart, 30 s in all by default) before
 * refusing. A failed lookup is not retried; it still refuses at once.
 *
 * @param {string} scriptName
 * @param {{ sha?: string, branch?: string, repo?: string, retries?: number, retryDelayMs?: number }} [opts]
 */
export function assertPrProvenance(scriptName, opts = {}) {
  if (requireEscapeHatchReason(scriptName)) return;

  const branch = opts.branch ?? resolveDefaultBranch();
  const tip = opts.sha ?? remoteTipSha(scriptName, branch);
  const repo = opts.repo ?? resolveRepoSlug(scriptName);
  const retries = opts.retries ?? 6;
  const retryDelayMs = opts.retryDelayMs ?? 5000;
  let sha = tip;
  let fetch = '';
  let pulls;
  const lookup = () => {
    pulls = ghApiJson(scriptName, `repos/${repo}/commits/${sha}/pulls`, 'PR provenance');
    return evaluatePrProvenance(pulls, branch);
  };
  let result = lookup();
  // A tip with a pull request of its own needs no walk, whatever is below it.
  if (!result.ok) {
    ({ commit: sha, fetch } = commitNeedingPr(scriptName, tip, branch));
    if (sha !== tip) result = lookup();
  }
  let attempts = 1;
  while (!result.ok && attempts <= retries) {
    if (attempts === 1) {
      process.stderr.write(`${scriptName}: no merged pull request yet, retrying (a fresh merge can take a moment to register)\n`);
    }
    sleepMs(retryDelayMs);
    result = lookup();
    attempts += 1;
  }

  if (!result.ok) {
    const elsewhere = (pulls ?? []).find((p) => p.merged_at != null);
    fail(scriptName, [
      `refuses: ${sha.slice(0, 8)} does not belong to a merged pull request, after ${attempts} checks over ${Math.round(((attempts - 1) * retryDelayMs) / 1000)}s.`,
      ``,
      ...(elsewhere ? [`PR #${elsewhere.number} was merged into ${elsewhere.base?.ref ?? 'an unknown branch'}, not ${branch}.`] : []),
      ...(fetch ? [`The carve-out check could not run here: git could not read what it needed. Try \`${fetch}\`, then deploy again.`] : []),
      `A fresh merge can take a moment to register with GitHub; if you just merged, run this again.`,
      `Merge into ${branch} via a PR, or use the escape hatch below only when you know`,
      `the state is right.`,
      ...escapeHatchLines(scriptName),
    ]);
  }
}

// A check gets these variables from the deploy's environment, plus CI=true as
// on a hosted runner, and nothing else: the deploy's own variables name live
// systems, and some tests write to the database a variable names. The limit: a
// check that loads a settings file from the checkout, or reads a credential
// from HOME, still can.
const CHECK_ENV = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'TERM'];

const isCommand = (c) => Array.isArray(c) && c.length > 0 && c.every((word) => typeof word === 'string' && word !== '');

/** HEAD and the `git status` lines of the checkout at `root`; the flag beats a git config that hides new files. */
function checkoutState(root, gitOpts) {
  const git = (...args) => execFileSync('git', args, { ...gitOpts, cwd: root });
  return { head: git('rev-parse', 'HEAD').trim(), status: git('status', '--porcelain', '--untracked-files=normal') };
}

/**
 * assertChecksPass — run the repo's own check commands in the current checkout
 * and require every one to exit 0. They run in order from the repo root, with
 * no shell, and the first that fails stops the run. HEAD and `git status` must
 * read the same afterwards, since the build must be of the tree that was tested
 * and another session can move a shared checkout while the checks run. Not seen:
 * a change to an ignored file, or to one already modified or untracked. After
 * assertMainAtOrigin in the same process, HEAD must still be the commit it
 * accepted, or no check runs.
 *
 * @param {string} scriptName
 * @param {string[][]} commands each the program, then its arguments, e.g. [['npm', 'test']]
 * @param {{ passEnv?: string[] }} [opts] passEnv names more variables the checks get
 */
export function assertChecksPass(scriptName, commands, opts = {}) {
  if (requireEscapeHatchReason(scriptName)) return;

  if (!Array.isArray(commands) || commands.length === 0 || !commands.every(isCommand)) {
    fail(scriptName, [
      `refuses: the check commands must be a non-empty list, each entry a program and its arguments as strings.`,
      `Got: ${JSON.stringify(commands)}`,
      `Write:  assertChecksPass('${scriptName}', [['npm', 'test'], ['npm', 'run', 'build']])`,
    ]);
  }
  const env = { CI: 'true' };
  const pass = (names) => {
    for (const name of names) if (process.env[name] !== undefined) env[name] = process.env[name];
  };
  pass(CHECK_ENV);
  // Git gets no more than that, and no passEnv: a GIT_DIR in the deploy's
  // environment would point it at another checkout than this process's.
  /** @type {import('node:child_process').ExecFileSyncOptionsWithStringEncoding} */
  const gitOpts = { env: { ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] };
  // One name given as plain text is a list of one, not a list of its letters.
  const passEnv = [opts.passEnv ?? []].flat();
  pass(passEnv);
  // A misspelled name would otherwise pass unnoticed, and a check that skips without it looks green.
  // By position, never by text: an entry can be a value, as in
  // [process.env.DATABASE_URL], and an API key has the shape of a name.
  passEnv.forEach((entry, i) => {
    if (typeof entry === 'string' && process.env[entry] !== undefined) return;
    process.stderr.write(`${scriptName}: passEnv entry ${i + 1} names no variable that is set, so no check gets it. Give the variable's name in quotes; its text is not shown in case it is a value.\n`);
  });
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], gitOpts).trim();
  const before = checkoutState(root, gitOpts);
  if (acceptedHeadSha && before.head !== acceptedHeadSha) {
    fail(scriptName, [
      `refuses: HEAD is ${before.head}, not ${acceptedHeadSha}, the commit assertMainAtOrigin accepted.`,
      `The checkout moved since, perhaps by another session. No check was run.`,
      `Run the deploy again from a checkout that nothing else moves.`,
      ...escapeHatchLines(scriptName),
    ]);
  }

  for (const [program, ...args] of commands) {
    const shown = [program, ...args].join(' ');
    process.stderr.write(`${scriptName}: running ${shown}\n`);
    const result = spawnSync(program, args, { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
    if (result.error || result.status !== 0) {
      let how = `exited with code ${result.status}`;
      if (result.signal) how = `was killed by ${result.signal}`;
      const error = /** @type {NodeJS.ErrnoException | undefined} */ (result.error);
      if (error) how = `could not be started (${error.code ?? error.message})`;
      fail(scriptName, [
        `refuses: check \`${shown}\` ${how}.`,
        `Checks do not get the deploy's own variables. If it needs one, name it:  { passEnv: ['NAME'] }`,
        ...escapeHatchLines(scriptName),
      ]);
    }
  }

  const after = checkoutState(root, gitOpts);
  if (after.head !== before.head || after.status !== before.status) {
    const lines = (status) => (status ? status.trimEnd().split('\n').map((l) => `  ${l}`) : ['  (clean)']);
    fail(scriptName, [
      `refuses: the checkout changed while the checks ran, so this is not the tree they tested.`,
      `A check changed the checkout, or another session did. Commit or discard the change, then deploy again.`,
      ``,
      ...(after.head !== before.head ? [`HEAD: ${before.head} -> ${after.head}`] : []),
      ...(after.status !== before.status
        ? [`\`git status --porcelain\` before:`, ...lines(before.status), `after:`, ...lines(after.status)]
        : []),
      ...escapeHatchLines(scriptName),
    ]);
  }
  process.stderr.write(`${scriptName}: ${commands.length} check command(s) passed\n`);
}
