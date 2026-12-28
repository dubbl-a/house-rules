#!/usr/bin/env node
// The gate's one entry to the ablation harness checks (#837). They start no Claude session but build fixtures for every
// case set and arm, so their time grows with each case, arm and rule file added: too long to run on every change, and
// only a change under research/ablation/ or to what the harness builds its fixtures from can break them. So
// `npm run verify` and the pull-request workflow both run this: it runs the checks when the change touches a watched
// path, and says so and exits 0 when it does not. It runs them whenever it cannot tell what changed (no base branch
// found), since a skip there would be a gate that quietly passes. The test files run side by side on a share of the
// machine (#926).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseCli, REPO_ROOT } from './lib.mjs';

// The harness's own folder, and what it reads at run time: the rule modules whose headings it swaps and renders into
// fixtures, the eval case definitions, the render CLI it builds its arms with, and the plugin texts its trials store or
// swap (the orchestration text, the agents, the wrap-up skill).
export const WATCHED = ['research/ablation/', 'plugins/house/modules/', 'plugins/house/evals/', 'plugins/house/scripts/',
  'plugins/house/orchestration/', 'plugins/house/agents/', 'plugins/house/skills/wrap-up/'];
const CHECKS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'harness-checks');
/** The checks module and its shard files; the module itself refuses to run when one of its shards is missing. */
const checkFiles = () => readdirSync(CHECKS_DIR).filter((f) => /^ablation-harness(\.shard\d+)?\.mjs$/.test(f)).map((f) => join(CHECKS_DIR, f));
// The same share as the `test` script in package.json: all but one core in CI and in a Claude Code cloud session, which
// has its machine to itself (`CLAUDE_CODE_REMOTE`, #1039), and about a third locally, since other
// sessions share the machine. TEST_CONCURRENCY overrides it.
const concurrency = () => process.env.TEST_CONCURRENCY || Math.max(1, process.env.CI || process.env.CLAUDE_CODE_REMOTE ? availableParallelism() - 1 : Math.floor(availableParallelism() / 3));

const USAGE = `usage: gate.mjs [--base <ref>] [--always]
Runs the ablation harness checks (node --test on harness-checks/ablation-harness*.mjs) when the change since the merge
base touches ${WATCHED.join(', ')}, and prints why it skipped otherwise.
--base <ref>   what the change is measured from (default: origin/$GITHUB_BASE_REF in a pull request, else origin/main, else main)
--always       run the checks whatever changed
Also runs them when no base is found. Exit 0 on a skip or a pass, the checks' own status otherwise, 2 on a usage error.
For the tests only: --repo <dir> reads the change from another checkout, --checks <file> runs another test file.`;

/** The watched path a changed file falls under, or undefined. A prefix ends in a slash, so `research/ablation-notes` never matches. */
export const watchedPrefix = (file) => WATCHED.find((w) => file.startsWith(w));

const git = (repo, ...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });

/** The merge base with the first base ref that resolves, or null. */
export function mergeBase(repo, base) {
  const candidates = base ? [base] : [process.env.GITHUB_BASE_REF && `origin/${process.env.GITHUB_BASE_REF}`, 'origin/main', 'main'].filter(Boolean);
  for (const ref of candidates) {
    const r = git(repo, 'merge-base', 'HEAD', ref);
    if (r.status === 0 && r.stdout.trim()) return { ref, sha: r.stdout.trim() };
  }
  return null;
}

/** Files changed since the merge base, committed or not: tracked changes against the working tree, plus untracked files.
 * `-z` because git quotes a name with a non-ASCII letter otherwise, and `--no-renames` so a moved file's old path is listed. */
export function changedFiles(repo, sha) {
  const lines = (r) => (r.status === 0 ? r.stdout.split('\0').filter(Boolean) : null);
  const tracked = lines(git(repo, 'diff', '--name-only', '-z', '--no-renames', sha));
  const untracked = lines(git(repo, 'ls-files', '-z', '--others', '--exclude-standard'));
  return tracked && untracked ? [...tracked, ...untracked] : null;
}

function main() {
  const opts = parseCli(process.argv.slice(2), { base: { type: 'string' }, always: { type: 'boolean' }, repo: { type: 'string' }, checks: { type: 'string' } }, USAGE);
  const repo = resolve(opts.repo ?? REPO_ROOT);
  const checks = opts.checks ? [resolve(opts.checks)] : checkFiles();
  const run = (why) => {
    console.log(`ablation checks: running, ${why}`);
    process.exit(spawnSync(process.execPath, ['--test', `--test-concurrency=${concurrency()}`, ...checks], { stdio: 'inherit' }).status ?? 1);
  };
  if (opts.always) run('--always');
  const base = mergeBase(repo, opts.base);
  if (!base) run(`no base branch found in ${repo} (tried ${opts.base ?? 'origin/$GITHUB_BASE_REF, origin/main, main'}), so what changed is unknown; fetch the base branch to let it skip`);
  const files = changedFiles(repo, base.sha);
  if (!files) run(`git could not list the changes since ${base.ref} in ${repo}`);
  const hit = files.find(watchedPrefix);
  if (hit) run(`${hit} changed since ${base.ref} (${files.filter(watchedPrefix).length} of ${files.length} files under ${[...new Set(files.filter(watchedPrefix).map(watchedPrefix))].join(', ')})`);
  console.log(`ablation checks: skipped, nothing under ${WATCHED.join(', ')} changed since ${base.ref} (${files.length} files changed); \`node research/ablation/scripts/gate.mjs --always\` runs them anyway`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
