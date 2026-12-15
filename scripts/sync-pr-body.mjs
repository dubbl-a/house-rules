#!/usr/bin/env node
// sync-pr-body.mjs: print the body of an adopter's sync pull request, the one
// release.yml's sync job opens. Usage:
//
//   sync-pr-body.mjs <version> <house.json before render> <house.json after render> <render stdout file> [--line]
//
// With --line only the "Co-load bytes:" line is printed, for adopter-preflight's
// step summary (#675); the version is then unused.
//
// The body is the standing sentence, a blank line, and one "Co-load bytes:"
// line: the byte total of the worst co-load set before the render, after it,
// the difference, and the largest rules in the set with their bytes, which is
// what a reviewer needs to see why the number moved (#675). The totals come
// from ratchet["coload:bytes"] in the two house.json files (#664); the rule
// list comes from the line `house render --apply` prints, and is left out
// when that line is missing, unparseable, or disagrees with the house.json
// total, so the line never states a set it cannot back.
//
// A before file that is missing or unreadable reads as "no record before". An
// after file that is missing or unreadable is the one failure: exit 1 with
// nothing on stdout, and the workflow falls back to the standing sentence.
//
// Rule file names come from the adopter repo, so they are untrusted text:
// backticks become ' and newlines spaces, so a name cannot close the code span
// or add a line to the body.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SHOWN = 3;
const KEY = 'coload:bytes';

/**
 * The recorded co-load byte total in a house.json text, or null when the text
 * is not a house.json object or holds no integer record.
 * @param {string | null} text
 * @returns {number | null}
 */
function recorded(text) {
  if (text === null) return null;
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const ratchet = data && typeof data === 'object' ? data.ratchet : null;
  const bytes = ratchet && typeof ratchet === 'object' ? ratchet[KEY] : null;
  return Number.isInteger(bytes) ? bytes : null;
}

/**
 * @param {string} path
 * @returns {string | null}
 */
function readOrNull(path) {
  try { return readFileSync(path, 'utf8'); } catch { return null; }
}

/**
 * The rules render listed on its "co-load bytes: recorded" line, or null when
 * the line is absent, malformed, or its rule bytes do not add up to `total`
 * (the checker's total is the sum over the set, so a mismatch means the list
 * is not the set the house.json record describes).
 * @param {string | null} render
 * @param {number} total
 * @returns {{ file: string, bytes: number }[] | null}
 */
function renderedRules(render, total) {
  if (render === null) return null;
  // Render prints its own line after a blank line (or first in the output). A
  // line that starts the same way inside other output, such as a path printed
  // in the narrowed-paths block, is not render's and is never read (#694).
  const m = /(?:^|\n\n)co-load bytes: recorded (\d+)(?: \(was [^)]*\))? in ratchet\["coload:bytes"\], the worst set on \d+ path\(s\), e\.g\. ([\s\S]*)$/.exec(render);
  if (!m || Number(m[1]) !== total) return null;
  // Render prints more after this line only on a re-run of the checker.
  const rest = m[2].split(/\n(?:Co-load findings that still hold|warning:)/)[0].trimEnd();
  // The example path is a tracked file's name and may itself hold " from: ", so
  // the list is the last one that parses and adds up, never the first (#694).
  const SEP = ' from: ';
  for (let at = rest.lastIndexOf(SEP); at !== -1; at = rest.lastIndexOf(SEP, at - 1)) {
    const rules = parseRules(rest.slice(at + SEP.length), total);
    if (rules) return rules;
  }
  return null;
}

/**
 * @param {string} tail the text after "from:" on render's co-load line
 * @param {number} total
 * @returns {{ file: string, bytes: number }[] | null}
 */
function parseRules(tail, total) {
  const rules = [];
  const entry = /(.+?) \((\d+)\)(?:, |$)/gsy;
  let at = 0;
  for (let e = entry.exec(tail); e; e = entry.exec(tail)) {
    rules.push({ file: e[1], bytes: Number(e[2]) });
    at = entry.lastIndex;
  }
  if (rules.length === 0 || at !== tail.length) return null;
  return rules.reduce((s, r) => s + r.bytes, 0) === total ? rules : null;
}

/**
 * @param {{ file: string, bytes: number }[]} rules
 * @returns {string}
 */
function ruleList(rules) {
  const shown = [...rules].sort((a, b) => b.bytes - a.bytes).slice(0, SHOWN)
    .map((r) => `\`${r.file.replace(/`/g, "'").replace(/\s*\n\s*/g, ' ')}\` (${r.bytes})`);
  const more = rules.length - SHOWN;
  if (more > 0) shown.push(`and ${more} other${more === 1 ? '' : 's'}`);
  return ` Largest rules in the worst set: ${shown.join(', ')}.`;
}

/**
 * The "Co-load bytes:" line.
 * @param {number | null} before
 * @param {number | null} after
 * @param {string | null} render
 * @returns {string}
 */
export function coloadLine(before, after, render) {
  if (after === null) {
    const why = render !== null && render.includes('no rule loads on any path') ? ' (no rule loads on any path)' : '';
    return before === null ? `Co-load bytes: no record before or after${why}.` : `Co-load bytes: ${before} before, no record after${why}.`;
  }
  const rules = renderedRules(render, after);
  const list = rules ? ruleList(rules) : '';
  if (before === null) return `Co-load bytes: no record before, ${after} after.${list}`;
  if (before === after) return `Co-load bytes: ${after} before and after, unchanged.${list}`;
  const diff = after - before;
  return `Co-load bytes: ${before} before, ${after} after, ${diff > 0 ? '+' : ''}${diff}.${list}`;
}

/**
 * @param {string} version
 * @param {string | null} beforeText
 * @param {string} afterText
 * @param {string | null} render
 * @returns {string}
 */
export function prBody(version, beforeText, afterText, render) {
  let data;
  try { data = JSON.parse(afterText); } catch { throw new Error('house.json after render is not JSON'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('house.json after render is not an object');
  const sentence = `Re-render of the house-rules ${version} payload by the house-rules release workflow. Merged automatically once every check passes.`;
  return `${sentence}\n\n${coloadLine(recorded(beforeText), recorded(afterText), render)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [version, beforePath, afterPath, renderPath, flag] = process.argv.slice(2);
    if (!version || !beforePath || !afterPath || !renderPath || process.argv.length > 7 || (flag !== undefined && flag !== '--line')) throw new Error('usage: sync-pr-body.mjs <version> <house.json before> <house.json after> <render stdout file> [--line]');
    const after = readOrNull(afterPath);
    if (after === null) throw new Error(`cannot read ${afterPath}`);
    const body = prBody(version, readOrNull(beforePath), after, readOrNull(renderPath));
    process.stdout.write(flag ? body.split('\n\n')[1] : body);
  } catch (e) {
    console.error(`sync-pr-body: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
