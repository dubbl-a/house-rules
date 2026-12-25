#!/usr/bin/env node
// Says whether a pull request needs the macOS job in .github/workflows/ci.yml, as `needed=true` or `needed=false` on
// stdout and in $GITHUB_OUTPUT. GitHub cancels a job it finds no Mac for within 15 minutes, and the required `verify`
// job then blocks the merge, so only a change to what the job tests should wait for one (#990). It answers true
// whenever it cannot tell what changed, and outside a pull request.
import { appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { changedFiles, mergeBase } from '../research/ablation/scripts/gate.mjs';

// The suites, the shell code they test, and the workflow. Not every file they read: the CLI that cloud-arming.sh runs
// also loads each module's module.json and files, which the Linux jobs cover. tests/needs-macos.test.mjs fails when a
// suite, or a plugin path a suite names, is not under one of these, or when one of these is gone.
export const WATCHED = [
  'plugins/house/hooks/',
  'plugins/house/modules/github/files/githooks/',
  'plugins/house/templates/pre-commit.d/',
  'plugins/house/scripts/house',
  'tests/hooks/',
  'tests/githooks/',
  'tests/templates/',
  'tests/git-quiet.sh',
  '.github/workflows/ci.yml',
  'scripts/needs-macos.mjs',
];

/** [needed, why] for the change from `base` (a branch name on origin) to the checkout in `repo`. */
export function needsMacos(repo, base) {
  if (!base) return [true, 'not a pull request'];
  const from = mergeBase(repo, `origin/${base}`);
  const files = from && changedFiles(repo, from.sha);
  if (!files) return [true, `could not read what changed since origin/${base}`];
  const hit = files.find((f) => WATCHED.some((w) => f.startsWith(w)));
  return hit ? [true, `${hit} changed`] : [false, `none of the ${files.length} changed files is one the macOS suites use`];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const [needed, why] = needsMacos(repo, process.env.GITHUB_BASE_REF);
  console.log(`needed=${needed} (${why})`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${needed}\n`);
}
