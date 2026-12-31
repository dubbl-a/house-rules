/**
 * scripts/house/deploy-guards.mjs
 *
 * Shared pre-flight guards for any script that pushes effects to a live
 * system (a site deploy, a console/admin deploy, a broadcast send). Re-
 * exports assertMainAtOrigin (assert-main-at-origin.mjs) so callers have one
 * import, and adds three checks. assertCiGreen and assertPrProvenance judge
 * the tip of the deploy branch as origin holds it now (remoteTipSha in
 * assert-main-at-origin.mjs), unless the caller passes a sha;
 * assertChecksPass judges the current checkout. Every one honors the shared
 * DEPLOY_FROM=any escape hatch (see assert-main-at-origin.mjs) — a bypass
 * prints its reason (or a notice when none was given), so it's visible after
 * the fact:
 *
 *   assertChecksPass — the repo's own check commands, run here, must all exit
 *     0 and must leave HEAD and `git status` as they were. They get an
 *     allowlisted environment, not the deploy's. HEAD must also still be the
 *     commit assertMainAtOrigin accepted, when it ran in this process.
 *   assertCiGreen — deprecated in favour of assertChecksPass (#1056). It still
 *     works, and goes in a later release.
 *     origin/<branch>'s tip commit must have at least one CI
 *     check run and every one must have concluded 'success' or 'neutral'
 *     (GitHub's non-failing conclusion; hosted Code Review always concludes
 *     neutral). Fails CLOSED on zero runs — a commit nothing has checked yet
 *     is not "passing". When the tip has zero runs (a squash-merge tip never
 *     gets one where CI runs on pull requests only), it falls back to the
 *     merged pull request whose merge commit is the tip: that PR's head must
 *     have runs, all passing, and the same tree as the tip. The check run of a
 *     Dependabot update job is not a check of the commit, so passed, failed or
 *     pending it is left out of the count, on the tip and on the PR head, with a
 *     line saying how many. Its workflow run's path tells it apart, not its
 *     name. If that lookup fails the run stays counted, and the guard refuses
 *     when such runs are the only passing ones. GitHub's own check of
 *     .github/dependabot.yml, which says only that the settings file is valid,
 *     is left out the same way, by its app. Every page of a commit's check
 *     runs is read, and the guard refuses when the distinct runs read do not
 *     number what GitHub reports. GitHub serves runs from a commit's newest
 *     1000 check suites only. Commit statuses, the older API some outside CI
 *     services report through, are not read: a failed one does not refuse.
 *   assertPrProvenance — origin/<branch>'s tip commit must belong to a
 *     pull request merged into that branch; one merged into another branch
 *     does not count. Always checked, also where the remote requires a pull
 *     request, because an admin can bypass that requirement. Commits that
 *     touch only house.json carveOuts paths, which may be pushed straight to
 *     the branch, are passed over unless they are merges, and the first commit
 *     below them that is not passed over must belong to one.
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
    // Node's default maxBuffer is 1 MB, and 100 check runs with long outputs pass it.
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
 * Every check run on a commit. GitHub answers a page at a time, so pages are
 * read until `total_count` runs are in hand or one comes back empty. Exits via
 * fail() unless the distinct run ids then number `total_count`: a run not read
 * could be the failing one, and a repeated page must not make up the count.
 */
function allCheckRuns(scriptName, repo, sha, purpose) {
  const runs = [];
  let total;
  for (let page = 1; ; page += 1) {
    const body = ghApiJson(scriptName, `repos/${repo}/commits/${sha}/check-runs?per_page=100&page=${page}`, purpose);
    total = body.total_count;
    const pageRuns = body.check_runs ?? [];
    runs.push(...pageRuns);
    if (!Number.isInteger(total) || runs.length >= total || pageRuns.length === 0) break;
  }
  const distinct = new Set(runs.map((r) => r.id)).size;
  if (distinct !== total) {
    fail(scriptName, [
      `refuses: could not read every check run on ${sha.slice(0, 8)}: read ${distinct} distinct, total_count is ${JSON.stringify(total) ?? 'missing'}.`,
      ``,
      `Runs still being created can move between pages. Run this again; if it persists, check`,
      `\`gh api "repos/${repo}/commits/${sha}/check-runs?per_page=100"\`.`,
      ...escapeHatchLines(scriptName),
    ]);
  }
  return runs;
}

/**
 * evaluateCiGreen — given the check-runs GitHub reports for one commit,
 * decide whether CI is green. A run passes when it concluded 'success' or
 * 'neutral', which GitHub defines as non-failing; every other conclusion,
 * 'skipped' included, and a null one (still pending) fails. Fails CLOSED on
 * zero runs: a commit nothing has checked yet must never read as passing, so
 * `ok` is false whenever `total` is 0, not vacuously true. Pure (no network,
 * no process exit) so it's directly testable with plain fixtures.
 *
 * @param {Array<{name?: string|null, conclusion?: string|null}>} checkRuns
 * @returns {{ ok: boolean, total: number, passing: number, failing: Array<{name: string, conclusion: string|null}> }}
 */
export function evaluateCiGreen(checkRuns = []) {
  const runs = checkRuns ?? [];
  if (runs.length === 0) {
    return { ok: false, total: 0, passing: 0, failing: [] };
  }
  const failing = runs
    .filter((r) => r.conclusion !== 'success' && r.conclusion !== 'neutral')
    .map((r) => ({ name: r.name ?? '(unnamed check)', conclusion: r.conclusion ?? null }));
  return { ok: failing.length === 0, total: runs.length, passing: runs.length - failing.length, failing };
}

/**
 * evaluatePrProvenance — given the pull requests GitHub associates with one
 * commit, decide whether that commit belongs to a merged PR. A commit can be
 * associated with multiple PRs (rebases, cherry-picks); any one merged entry
 * is enough. With `branch`, only a PR merged into that branch counts. Pure,
 * same testing rationale as evaluateCiGreen.
 *
 * @param {Array<{number?: number|null, merged_at?: string|null, base?: {ref?: string}|null}>} pulls
 * @param {string} [branch]
 * @returns {{ ok: boolean, mergedPulls: number[] }}
 */
export function evaluatePrProvenance(pulls = [], branch = undefined) {
  const merged = (pulls ?? []).filter((p) => p.merged_at != null && (branch === undefined || p.base?.ref === branch));
  return { ok: merged.length > 0, mergedPulls: merged.map((p) => p.number).filter((n) => n != null) };
}

/** Run `gh api <path>`, JSON-parsed; null on any failure (never exits). */
function ghApiJsonOrNull(apiPath) {
  try {
    return JSON.parse(execFileSync('gh', ['api', apiPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return null;
  }
}

// The path GitHub gives the workflow run of a Dependabot update job. A workflow
// file in a repo sits under .github/workflows/, so none can have this path.
const DEPENDABOT_RUN_PATH = 'dynamic/dependabot/dependabot-updates';

// GitHub's check of .github/dependabot.yml comes from the Dependabot app itself;
// update jobs run in Actions. A repo cannot post a check under this app.
const isDependabotSettingsCheck = (checkRun) => checkRun.app?.slug === 'dependabot';

const mayBeDependabotJob = (checkRun) => checkRun.app?.slug === 'github-actions' && checkRun.name === 'Dependabot';

/** The workflow path of a check run's Actions run; null when it cannot be read. */
function workflowPathOf(repo, checkRun) {
  const runId = checkRun.details_url?.match(/\/actions\/runs\/(\d+)\//)?.[1];
  return (runId && ghApiJsonOrNull(`repos/${repo}/actions/runs/${runId}`)?.path) || null;
}

/**
 * The check runs on a commit that say something about it: all of them, less
 * Dependabot's update jobs and the check of its settings file. Exits via fail()
 * when the rest would read as green on runs that could not be told apart from an
 * update job.
 */
function checkRunsToCount(scriptName, repo, sha, allRuns = []) {
  const short = sha.slice(0, 8);
  // Dropped before anything reads them: a passing one would look like CI (#1054).
  const checkRuns = allRuns.filter((r) => !isDependabotSettingsCheck(r));
  const settingsChecks = allRuns.length - checkRuns.length;
  if (settingsChecks > 0) {
    process.stderr.write(`${scriptName}: left out ${settingsChecks} check(s) of the Dependabot settings file on ${short}, not a check of the code\n`);
  }
  // Green with a passing run that is no update job: no lookup can change that.
  if (evaluateCiGreen(checkRuns).ok && checkRuns.some((r) => !mayBeDependabotJob(r))) return checkRuns;
  const counted = [];
  let identified = false;
  for (const run of checkRuns) {
    const path = mayBeDependabotJob(run) ? workflowPathOf(repo, run) : undefined;
    if (path === DEPENDABOT_RUN_PATH) continue;
    counted.push(run);
    if (path !== null) identified = true;
  }
  const left = checkRuns.length - counted.length;
  if (left > 0) {
    process.stderr.write(`${scriptName}: left out ${left} Dependabot update job(s) on ${short}, not a check of the commit\n`);
  }
  if (!identified && evaluateCiGreen(counted).ok) {
    fail(scriptName, [
      `refuses: could not identify the check run(s) named Dependabot on ${short}, and no other run shows CI ran there.`,
      ``,
      `\`gh api repos/${repo}/actions/runs/<run id>\` did not say which workflow ran them, so they may be`,
      `Dependabot update jobs. Run this again; if it persists, check that gh can read Actions runs.`,
      ...escapeHatchLines(scriptName),
    ]);
  }
  return counted;
}

/**
 * findMergedPrForTip — pick, from the pull requests GitHub associates with a
 * commit, the merged one whose merge commit is that commit. Pure.
 *
 * @param {Array<{number?: number, merged_at?: string|null, merge_commit_sha?: string|null, head?: {sha?: string}}>} pulls
 * @param {string} sha
 * @returns {{ number: number, headSha: string }|null}
 */
export function findMergedPrForTip(pulls, sha) {
  const pr = (pulls ?? []).find((p) => p && p.merged_at != null && p.merge_commit_sha === sha && p.head?.sha);
  return pr ? { number: pr.number, headSha: pr.head.sha } : null;
}

// `gh run watch` only follows a run that exists, and a tip with zero check runs
// may never get one: a workflow with no push trigger starts none (#969).
const startCiLines = (branch) => [
  `  gh workflow run <workflow file> --ref ${branch}`,
  `  gh run watch`,
  `(\`gh workflow run\` needs a \`workflow_dispatch\` trigger in that workflow file.)`,
];

/**
 * Fallback for a tip with zero check runs: certify it by the merged pull
 * request whose merge commit is the tip. The PR head must have at least one
 * run, every run passing (evaluateCiGreen's set), and the same tree as the
 * tip. Both trees come from the API (`git/commits/<sha>`), because the head
 * commit is usually not fetched locally. Exits via fail() on any shortfall.
 */
function certifyByMergedPrHead(scriptName, repo, sha, branch) {
  const short = sha.slice(0, 8);
  const pr = findMergedPrForTip(ghApiJson(scriptName, `repos/${repo}/commits/${sha}/pulls`, 'the merged PR for the tip'), sha);
  if (!pr) {
    fail(scriptName, [
      `refuses: ${short} has zero CI check runs and no merged pull request has it as its merge commit.`,
      ``,
      `Zero runs is not success. If a push run is still coming, wait for it with \`gh run watch\`.`,
      `If none starts, start CI on the branch yourself:`,
      ...startCiLines(branch),
      ...escapeHatchLines(scriptName),
    ]);
    return;
  }
  const head = pr.headSha.slice(0, 8);
  const headChecks = allCheckRuns(scriptName, repo, pr.headSha, 'CI status of the PR head');
  const headRuns = evaluateCiGreen(checkRunsToCount(scriptName, repo, pr.headSha, headChecks));
  if (!headRuns.ok) {
    fail(scriptName, [
      headRuns.total === 0
        ? `refuses: ${short} has zero CI check runs, and PR #${pr.number} head ${head} has zero CI check runs too.`
        : `refuses: ${short} has zero CI check runs, and PR #${pr.number} head ${head} is not CI-green.`,
      ``,
      ...headRuns.failing.map((r) => `  ${r.name}: ${r.conclusion ?? '(pending)'}`),
      ...(headRuns.total === 0 ? [`Start CI on the branch yourself:`, ...startCiLines(branch)] : []),
      ...escapeHatchLines(scriptName),
    ]);
    return;
  }
  const treeOf = (c) => ghApiJson(scriptName, `repos/${repo}/git/commits/${c}`, 'a commit tree').tree?.sha;
  const tipTree = treeOf(sha);
  const headTree = treeOf(pr.headSha);
  if (!tipTree || tipTree !== headTree) {
    fail(scriptName, [
      `refuses: ${short} has zero CI check runs, and PR #${pr.number} head ${head} has a different tree (tip ${tipTree ?? 'unknown'}, head ${headTree ?? 'unknown'}).`,
      ``,
      `The merge changed content the PR's checks never saw. Run CI on the tip:`,
      ...startCiLines(branch),
      ...escapeHatchLines(scriptName),
    ]);
    return;
  }
  process.stderr.write(`${scriptName}: tip has no check runs; certified by PR #${pr.number} head ${head}, same tree (${headRuns.passing} passing runs; trees read from the API)\n`);
}

/**
 * assertCiGreen — require every CI check run on a commit (origin/<branch>'s
 * tip by default) to have concluded 'success' or 'neutral', Dependabot's own
 * runs aside (checkRunsToCount). Fails closed on zero runs.
 *
 * @param {string} scriptName
 * @param {{ sha?: string, branch?: string, repo?: string }} [opts] sha
 *   defaults to origin/<branch>'s tip; branch defaults to resolveDefaultBranch();
 *   repo defaults to the auto-resolved GitHub slug. All overridable so
 *   callers (and tests) can point this at any commit/branch/repo.
 */
export function assertCiGreen(scriptName, opts = {}) {
  if (requireEscapeHatchReason(scriptName)) return;

  const branch = opts.branch ?? resolveDefaultBranch();
  const sha = opts.sha ?? remoteTipSha(scriptName, branch);
  const repo = opts.repo ?? resolveRepoSlug(scriptName);
  const checks = allCheckRuns(scriptName, repo, sha, 'CI status');
  const result = evaluateCiGreen(checkRunsToCount(scriptName, repo, sha, checks));

  if (!result.ok && result.total === 0) {
    certifyByMergedPrHead(scriptName, repo, sha, branch);
  } else if (!result.ok) {
    fail(scriptName, [
      `refuses: ${sha.slice(0, 8)} is not CI-green.`,
      ``,
      ...result.failing.map((r) => `  ${r.name}: ${r.conclusion ?? '(pending)'}`),
      ``,
      `Wait for it to finish, or fix it:`,
      `  gh run watch`,
      ...escapeHatchLines(scriptName),
    ]);
  }
}

// One bash `case` per path, as the git hooks match a carve-out, so `*` crosses
// `/`. Path and globs are arguments, never part of the script, and -p keeps
// BASH_ENV from changing how case matches.
const CASE_SCRIPT = 'path=$1; shift; for glob; do case "$path" in $glob) exit 0 ;; esac; done; exit 1';

const matchesCarveOut = (path, globs) =>
  globs.length > 0 && spawnSync('bash', ['-p', '-c', CASE_SCRIPT, 'bash', path, ...globs], { stdio: 'ignore' }).status === 0;

/**
 * The commit that must belong to a merged pull request for `sha` to deploy:
 * walking down first parents from it, the first that is a merge, changes nothing
 * against its parent, or changes a path no carveOuts glob matches. The globs are those
 * in house.json at that parent, so a push that widens the list cannot excuse
 * itself. Exits via fail() at a commit with no parent, and where git lacks a
 * commit it must read.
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
  const mustGit = (commit, ...args) => {
    try {
      return git(...args);
    } catch {
      let shallow = false;
      try {
        shallow = git('rev-parse', '--is-shallow-repository').trim() === 'true';
      } catch {
        // Not a repository: the fetch below is still the first thing to try.
      }
      fail(scriptName, [
        `refuses: git does not have ${commit.slice(0, 8)} here, so it cannot tell which commit needs a merged pull request.`,
        ``,
        `Fetch the history, then deploy again:`,
        shallow ? `  git fetch --unshallow origin` : `  git fetch origin ${branch}`,
        ...escapeHatchLines(scriptName),
      ]);
      return ''; // unreachable (fail() exits)
    }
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
  for (let passed = 0; ; passed += 1) {
    // The raw commit names its parent even where a shallow clone hides it.
    const header = mustGit(commit, 'cat-file', 'commit', commit).split('\n\n')[0];
    const [parent = '', ...mergedIn] = Array.from(header.matchAll(/^parent ([0-9a-f]+)$/gm), (m) => m[1]);
    if (!parent) {
      fail(scriptName, [
        `refuses: ${commit.slice(0, 8)} has no parent, so no pull request can have merged it.`,
        ``,
        `Merge a change into ${branch} through a pull request, then deploy that.`,
        ...escapeHatchLines(scriptName),
      ]);
    }
    mustGit(parent, 'cat-file', 'commit', parent);
    const globs = carveOutsAt(parent);
    // --ignore-submodules=none: .gitmodules can otherwise hide a submodule's change.
    const paths = mustGit(parent, 'diff-tree', '-r', '-z', '--name-only', '--no-renames', '--ignore-submodules=none', parent, commit)
      .split('\0')
      .filter(Boolean);
    // A merge is never passed over: it can match its first parent but for
    // carve-out paths and still drop what the other parent holds.
    if (mergedIn.length > 0 || paths.length === 0 || !paths.every((path) => matchesCarveOut(path, globs))) {
      if (passed > 0) {
        process.stderr.write(`${scriptName}: passed over ${passed} commit(s) that touch only carveOuts paths; judging ${commit.slice(0, 8)} instead\n`);
      }
      return commit;
    }
    commit = parent;
  }
}

/**
 * assertPrProvenance — require a commit (origin/<branch>'s tip by default) to
 * belong to a pull request merged into <branch>. A commit that touches only
 * carveOuts paths needs none, so the one commitNeedingPr finds below it is
 * asked about instead.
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
  const sha = commitNeedingPr(scriptName, opts.sha ?? remoteTipSha(scriptName, branch), branch);
  const repo = opts.repo ?? resolveRepoSlug(scriptName);
  const retries = opts.retries ?? 6;
  const retryDelayMs = opts.retryDelayMs ?? 5000;
  let pulls;
  const lookup = () => {
    pulls = ghApiJson(scriptName, `repos/${repo}/commits/${sha}/pulls`, 'PR provenance');
    return evaluatePrProvenance(pulls, branch);
  };
  let result = lookup();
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
  pass(opts.passEnv ?? []);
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
