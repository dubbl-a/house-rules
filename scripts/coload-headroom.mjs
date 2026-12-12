#!/usr/bin/env node
// coload-headroom.mjs: print one line for adopter-preflight's step summary
// (#696): the worst co-load set in lines, the adopter's ceiling, and the room
// between them, so a set a line or two under the ceiling is visible before a
// release pushes it over. Usage:
//
//   coload-headroom.mjs <checker --json output file> <house.json>
//
// The numbers come from the checker's own `coloadWorst` (the worst set whether
// or not it is over the ceiling) and the docs module's `maxCoLoadLines` in
// house.json, defaulting to 400 as the checker does. Report only: it never
// fails on a finding. A missing or unreadable input prints a "not available"
// line and exits 0, so the preflight step's result is decided by the checker
// alone. Paths come from the adopter repo, so backticks become ' and newlines
// spaces.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_CEILING = 400;

/**
 * @param {string | null} text
 * @returns {any}
 */
function parse(text) {
  if (text === null) return null;
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * @param {string} path
 * @returns {string | null}
 */
function readOrNull(path) {
  try { return readFileSync(path, 'utf8'); } catch { return null; }
}

/**
 * The "Co-load lines:" line.
 * @param {string | null} checkText the checker's --json output
 * @param {string | null} houseText house.json after render
 * @returns {string}
 */
export function headroomLine(checkText, houseText) {
  const check = parse(checkText);
  const worst = check && typeof check === 'object' ? check.coloadWorst : null;
  if (!worst || !Number.isInteger(worst.sum)) {
    return check && typeof check === 'object' && 'coloadWorst' in check
      ? 'Co-load lines: no rule loads on any path.'
      : 'Co-load lines: not available.';
  }
  const docs = parse(houseText)?.modules?.docs?.config;
  const ceiling = docs && Number.isFinite(docs.maxCoLoadLines) ? docs.maxCoLoadLines : DEFAULT_CEILING;
  const room = ceiling - worst.sum;
  const where = typeof worst.path === 'string' ? `, e.g. \`${worst.path.replace(/`/g, "'").replace(/\s*\n\s*/g, ' ')}\`` : '';
  const verdict = room >= 0 ? `${room} line${room === 1 ? '' : 's'} of headroom` : `${-room} line${room === -1 ? '' : 's'} over`;
  return `Co-load lines: worst set ${worst.sum} of ${ceiling}, ${verdict}${where}.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [checkPath, housePath] = process.argv.slice(2);
  if (!checkPath || !housePath || process.argv.length > 4) {
    console.error('usage: coload-headroom.mjs <checker --json output file> <house.json>');
    process.exit(1);
  }
  console.log(headroomLine(readOrNull(checkPath), readOrNull(housePath)));
}
