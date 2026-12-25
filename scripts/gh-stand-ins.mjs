#!/usr/bin/env node
// gh-stand-ins.mjs: print one line for adopter-preflight (#979) when the render
// changed a vendored script that calls `gh` and the adopter has tests that look
// like they stand in for `gh`, which may then need the new calls. Usage:
//
//   gh-stand-ins.mjs <rendered adopter checkout>
//
// Prints nothing when either half is absent, and "could not check" when git or a
// file read fails. Always exits 0 once it has a path. It reads files and runs no
// adopter code. The checkout is private and the log is public, so the line holds
// a count and this package's own script paths (from .house/lock.json), nothing
// else from the adopter.
//
// A hint, not a verdict. It misses: a stand-in outside a test file (a helper or
// fixture elsewhere, unless it is a file named `gh` in a test directory); a
// path built some other way than join/resolve, a shell redirect or a helper
// that takes 'gh' as its first argument; a mock of a
// wrapper or HTTP layer rather than child_process; non-JS mocks such as a
// patched Python subprocess; a script that reaches `gh` only through an import
// or a variable, or that stopped calling it. It compares with the adopter's
// current copy, so a change from an earlier release it has not synced counts too.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION_HEADER = /house-managed(:begin)?\s+v\d/;
const SCRIPT = /^\.githooks\/|\.([cm]?js|sh)$/;
const COMMENT = /^\s*(\/\/|\/\*|\*|#)/;
const CALLS_GH = [
  /\b(exec|execFile|spawn)(Sync)?\(\s*['"`]gh\b/,
  /\bgh\s+(api|auth|issue|label|pr|release|repo|run|search|secret|workflow)\b/,
];

const NOT_THEIRS = /^\.house\/|^scripts\/house\/|(^|\/)node_modules\//;
const TEST_FILE = /(^|\/)(tests?|__tests__|specs?)\/|\.(test|spec)\.[^/]+$|_test\.[^/.]+$|(^|\/)test_[^/]+$/;
const STAND_IN = [
  /\b(join|resolve)\([^\n]*,\s*['"`]gh['"`]\s*\)/, // a file named gh, to put on PATH
  // a helper that writes the fake, as in fakeBin('gh', body); not a test's name, nor a call that runs gh
  /\b(?!(?:test|it|describe|exec\w*|spawn\w*|run\w*|which)\b)\w+\(\s*['"`]gh['"`]\s*,/,
  />\s*["']?[^\s"']*\/gh["']?(\s|$)/m, // the same from a shell test
  /^\s*(function\s+gh\b|gh\s*\(\)\s*\{)/m, // a shell function named gh
];
const MOCK = /\b(vi|jest)\.(mock|doMock|spyOn)\(|\bmock\.(method|module)\(|\bsinon\.|\bmockImplementation|\bmockReturnValue/;
const GH_WORD = /['"`]gh['"`]|['"`]gh (api|pr|repo|issue|release|run)\b/;

/** @param {string} body */
const isStandIn = (body) =>
  STAND_IN.some((re) => re.test(body)) || (body.includes('child_process') && MOCK.test(body) && GH_WORD.test(body));

/** @param {string} body */
const callsGh = (body) =>
  body.split('\n').some((l) => !COMMENT.test(l) && CALLS_GH.some((re) => re.test(l)));

/** @param {string} body */
const unversioned = (body) => body.split('\n').filter((l) => !VERSION_HEADER.test(l)).join('\n');

/**
 * The line to print, or '' when there is nothing to say. Throws when it cannot tell.
 * @param {string} repo
 * @returns {string}
 */
export function standInLine(repo) {
  const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  const read = (/** @type {string} */ path) => readFileSync(join(repo, path), 'utf8');

  const managed = new Set(JSON.parse(read('.house/lock.json')).files.map((f) => f.path));
  // status NUL path NUL, repeated.
  const diff = git('diff', '--name-status', '--no-renames', '-z', 'HEAD').split('\0');
  const scripts = [];
  for (let i = 0; i + 1 < diff.length; i += 2) {
    const [status, path] = [diff[i], diff[i + 1]];
    if (status === 'D' || !managed.has(path) || !SCRIPT.test(path)) continue;
    const now = read(path);
    if (status !== 'A' && unversioned(git('show', `HEAD:${path}`)) === unversioned(now)) continue;
    if (callsGh(now)) scripts.push(path);
  }
  if (!scripts.length) return '';

  let count = 0;
  let unread = null;
  for (const path of git('ls-files', '-z').split('\0')) {
    if (!path || NOT_THEIRS.test(path) || !TEST_FILE.test(path)) continue;
    if (/(^|\/)gh$/.test(path)) { count++; continue; }
    try { if (isStandIn(read(path))) count++; } catch (e) { unread = e; }
  }
  if (!count) {
    if (unread) throw unread;
    return '';
  }
  return `gh stand-ins: the render changes ${scripts.join(', ')}, which calls gh, and ${count} test file${count === 1 ? ' here looks like it stands' : 's here look like they stand'} in for gh.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    console.error('usage: gh-stand-ins.mjs <rendered adopter checkout>');
    process.exit(1);
  }
  let line;
  try { line = standInLine(process.argv[2]); } catch { line = 'gh stand-ins: could not check.'; }
  if (line) console.log(line);
}
