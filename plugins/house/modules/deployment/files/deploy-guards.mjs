/**
 * scripts/house/deploy-guards.mjs
 *
 * Shared pre-flight guards for any script that pushes effects to a live
 * system (a site deploy, a console/admin deploy, a broadcast send). Re-
 * exports assertMainAtOrigin (assert-main-at-origin.mjs) so callers have one
 * import, and adds two checks. Every one honors the shared DEPLOY_FROM=any
 * escape hatch (see assert-main-at-origin.mjs) — a bypass prints its reason
 * (or a notice when none was given), so it's visible after the fact:
 *
 *   assertCiGreen — origin/<branch>'s tip commit must have at least one CI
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
 *     when such runs are the only passing ones. Every page of a commit's check
 *     runs is read, and the guard refuses when the distinct runs read do not
 *     number what GitHub reports. GitHub serves runs from a commit's newest
 *     1000 check suites only. Commit statuses, the older API some outside CI
 *     services report through, are not read: a failed one does not refuse.
 *   assertPrProvenance — origin/<branch>'s tip commit must belong to a
 *     merged pull request. Skipped, with a line saying so, when the branch
 *     requires a pull request at the remote (branch protection or a ruleset); when that
 *     query fails or is unavailable the check runs.
 *
 * assertPrProvenance exists as application code, not server-side branch
 * protection, because a private repo on a free GitHub plan cannot enforce
 * "this branch only moves via a merged PR" server-side (classic branch
 * protection and the newer rulesets API both refuse with a 403 upgrade
 * message on that tier). Where the target repo DOES have branch protection
 * or rulesets available, prefer configuring it there — this guard is the
 * fallback for when that isn't an option.
 *
 * The repo slug used for the GitHub API calls is resolved automatically
 * (`gh repo view`, falling back to parsing `git remote get-url origin`) — it
 * is never hardcoded, so this file is safe to vendor into any repo as-is.
 */

import { execFileSync } from 'node:child_process';
import {
  assertMainAtOrigin,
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

function git(cmd) {
  return execFileSync('git', cmd.split(' '), { encoding: 'utf8' }).trim();
}

function originRefSha(branch) {
  return execFileSync('git', ['rev-parse', `origin/${branch}`], { encoding: 'utf8' }).trim();
}

/** Resolve `owner/repo` for the GitHub API calls below. No hardcoded slug. */
function resolveRepoSlug(scriptName) {
  try {
    return execFileSync('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    // gh not installed/authenticated, or not a GitHub remote — fall back to
    // parsing `origin`'s URL (handles both git@github.com:owner/repo.git and
    // https://github.com/owner/repo.git).
  }
  try {
    const url = git('remote get-url origin');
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
 * is enough. Pure, same testing rationale as evaluateCiGreen.
 *
 * @param {Array<{number?: number|null, merged_at?: string|null}>} pulls
 * @returns {{ ok: boolean, mergedPulls: number[] }}
 */
export function evaluatePrProvenance(pulls = []) {
  const merged = (pulls ?? []).filter((p) => p.merged_at != null);
  return { ok: merged.length > 0, mergedPulls: merged.map((p) => p.number).filter((n) => n != null) };
}

/**
 * evaluateBranchProtection — decide whether the remote requires a pull
 * request on a branch, from the two API answers. `protection` is the parsed
 * body of branches/<branch>/protection (null when the call failed or 404'd)
 * and `rules` the parsed array from rules/branches/<branch> (null on failure).
 * Only a pull-request requirement counts: protection that requires status
 * checks alone, or a ruleset that only blocks deletion or force-push, still
 * allows a direct push. Anything else, failures included, reads as "not
 * required", so the provenance fallback still runs. Pure, like the others.
 *
 * @param {Record<string, unknown>|null} protection
 * @param {Array|null} rules
 * @returns {{ requiresPr: boolean, via: 'branch protection'|'ruleset'|null }}
 */
export function evaluateBranchProtection(protection, rules) {
  if (protection && typeof protection === 'object' && !Array.isArray(protection) && protection.required_pull_request_reviews) {
    return { requiresPr: true, via: 'branch protection' };
  }
  if (Array.isArray(rules) && rules.some((r) => r && r.type === 'pull_request')) {
    return { requiresPr: true, via: 'ruleset' };
  }
  return { requiresPr: false, via: null };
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

const mayBeDependabotJob = (checkRun) => checkRun.app?.slug === 'github-actions' && checkRun.name === 'Dependabot';

/** The workflow path of a check run's Actions run; null when it cannot be read. */
function workflowPathOf(repo, checkRun) {
  const runId = checkRun.details_url?.match(/\/actions\/runs\/(\d+)\//)?.[1];
  return (runId && ghApiJsonOrNull(`repos/${repo}/actions/runs/${runId}`)?.path) || null;
}

/**
 * The check runs on a commit that say something about it: all of them, less
 * Dependabot's update jobs. Exits via fail() when the rest would read as green
 * on runs that could not be told apart from an update job.
 */
function checkRunsToCount(scriptName, repo, sha, checkRuns = []) {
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
  const short = sha.slice(0, 8);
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
 * tip by default) to have concluded 'success' or 'neutral', Dependabot update
 * jobs aside (checkRunsToCount). Fails closed on zero runs.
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
  const sha = opts.sha ?? originRefSha(branch);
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

/**
 * assertPrProvenance — require a commit (origin/<branch>'s tip by default) to
 * belong to a merged pull request, unless the remote requires a pull request on the
 * remote. See this module's header for when this substitutes for server-side
 * branch protection.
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
  const sha = opts.sha ?? originRefSha(branch);
  const repo = opts.repo ?? resolveRepoSlug(scriptName);
  const prot = evaluateBranchProtection(
    ghApiJsonOrNull(`repos/${repo}/branches/${branch}/protection`),
    ghApiJsonOrNull(`repos/${repo}/rules/branches/${branch}`),
  );
  if (prot.requiresPr) {
    process.stderr.write(`${scriptName}: PR provenance skipped, ${branch} requires a pull request at the remote (${prot.via})\n`);
    return;
  }
  process.stderr.write(`${scriptName}: ${branch} pull request requirement not found or unavailable at the remote, checking PR provenance\n`);
  const retries = opts.retries ?? 6;
  const retryDelayMs = opts.retryDelayMs ?? 5000;
  const lookup = () => evaluatePrProvenance(ghApiJson(scriptName, `repos/${repo}/commits/${sha}/pulls`, 'PR provenance'));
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
    fail(scriptName, [
      `refuses: ${sha.slice(0, 8)} does not belong to a merged pull request, after ${attempts} checks over ${Math.round(((attempts - 1) * retryDelayMs) / 1000)}s.`,
      ``,
      `A fresh merge can take a moment to register with GitHub; if you just merged, run this again.`,
      `Merge via a PR, or use the escape hatch below only when you know`,
      `the state is right.`,
      ...escapeHatchLines(scriptName),
    ]);
  }
}
