#!/usr/bin/env node
// adopter-activity.mjs: decide whether the release workflow syncs an adopter,
// by whether anyone has worked in it lately. Reads the JSON of
// GET /repos/{owner}/{repo}/commits on stdin, one page or the array of pages
// `gh api --paginate --slurp` prints; argv is the window in days. Prints one
// of: active | inactive.
//
//   active    a commit committed within the window is real work
//   inactive  no commit is
//
// Not real work: the sync's own squash commit, which is authored by the owner's
// account and would keep every adopter active for good, and a commit authored
// by Dependabot or by a workflow's token. Exit 1, printing nothing, when stdin
// is not a commits response, a commit in it lacks a message or a commit date,
// or the day count is not a positive whole number.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SYNC_SUBJECT = /^chore: sync house-rules v?\d+\.\d+\.\d+/;
const IGNORED_AUTHORS = new Set(['dependabot[bot]', 'github-actions[bot]']);

export function activityVerdict(body, days, now = Date.now()) {
  if (!/^[1-9]\d*$/.test(days ?? '')) throw new Error('usage: adopter-activity.mjs <days>');
  if (!Array.isArray(body)) throw new Error('not a commits array');
  const commits = body.every(Array.isArray) ? body.flat() : body;
  const since = now - Number(days) * 86400000;
  // Every commit is read before any decides, so a bad one is never passed over.
  const real = commits.map((c) => {
    const message = c?.commit?.message;
    const date = Date.parse(c?.commit?.committer?.date);
    if (typeof message !== 'string' || Number.isNaN(date)) throw new Error('a commit has no message or commit date');
    // A commit whose email matches no account has no author login, only a name.
    const byBot = IGNORED_AUTHORS.has(c.author?.login) || IGNORED_AUTHORS.has(c.commit.author?.name);
    return date >= since && !byBot && !SYNC_SUBJECT.test(message);
  });
  return real.includes(true) ? 'active' : 'inactive';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(activityVerdict(JSON.parse(readFileSync(0, 'utf8')), process.argv[2]));
  } catch (e) {
    console.error(`adopter-activity: ${e.message}`);
    process.exit(1);
  }
}
