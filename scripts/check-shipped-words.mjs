#!/usr/bin/env node
// check-shipped-words.mjs: hold the text this package ships to a committed
// word record, so a trim cannot grow back unnoticed. Two counts are held: the
// rule sources (plugins/house/modules/*/rules/*.md, summed) and the
// session-start text (plugins/house/orchestration/ORCHESTRATION.md). The record
// is scripts/shipped-words.json. Usage:
//
//   check-shipped-words.mjs [--repo <dir>]
//
// Why not house.json: lengthLimits tightens only line counts, rule text sits on
// very long lines, and render rewrites ratchet["coload:bytes"] on every apply,
// so none of them stops the words growing. Words are runs of characters between
// ASCII whitespace, as `wc -w` counts them in the C locale. A rule file's lines
// that are wholly one comment are left out, since Claude Code drops them on load.
//
// A count over its record fails unless a raise covers it: an entry in
// `raises` with `text` ("rules" or "orchestration"), `from` equal to the
// record, an integer `to` of at least the count, a `why`, and a `decided`
// date, as ratchetRaises does for the checker. A count under its record fails
// too, so the record moves down in the same change as the trim. Exit 1 on any
// finding.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RECORD = 'scripts/shipped-words.json';
const at = process.argv.indexOf('--repo');
const ROOT = at > 0 ? process.argv[at + 1] : join(dirname(fileURLToPath(import.meta.url)), '..');

const countWords = (text) => text.split(/[ \t\n\v\f\r]+/).filter(Boolean).length;
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const dropCommentLines = (text) => text.replace(/^<!--(?:(?!-->).)*-->[ \t\r]*$/gm, '');

/** @returns {string[]} */
function ruleFiles() {
  const mods = join(ROOT, 'plugins/house/modules');
  return readdirSync(mods).sort().flatMap((m) => {
    const dir = join('plugins/house/modules', m, 'rules');
    return existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.md')).sort().map((f) => join(dir, f)) : [];
  });
}

const live = {
  rules: ruleFiles().reduce((n, f) => n + countWords(dropCommentLines(read(f))), 0),
  orchestration: countWords(read('plugins/house/orchestration/ORCHESTRATION.md')),
};
const record = JSON.parse(read(RECORD));
const raises = Array.isArray(record.raises) ? record.raises : [];
const findings = [];

for (const [key, count] of Object.entries(live)) {
  const held = record[key];
  if (!Number.isInteger(held) || held < 0) {
    findings.push(`${RECORD}: "${key}" must be a non-negative integer, the shipped word count; set it to ${count}.`);
    continue;
  }
  if (count > held) {
    const raise = raises.find((r) => r && r.text === key && r.from === held && Number.isInteger(r.to) && r.to >= count
      && typeof r.why === 'string' && r.why.trim() !== '' && /^\d{4}-\d{2}-\d{2}$/.test(r.decided ?? ''));
    if (raise) { console.log(`${key}: ${count} words, record ${held}, raised to ${raise.to} (${raise.decided}): ${raise.why}`); continue; }
    findings.push(`${key}: ${count} words, over the record of ${held} in ${RECORD}. Cut text until it is back to ${held} or under, or add a raise to "raises" that argues for the growth: {"text": "${key}", "from": ${held}, "to": ${count}, "why": "<what the new words do that nothing shorter could>", "decided": "YYYY-MM-DD"}.`);
  } else if (count < held) {
    findings.push(`${key}: ${count} words, under the record of ${held} in ${RECORD}. In this same change, set "${key}" to ${count}, so the trim cannot grow back.`);
  } else {
    console.log(`${key}: ${count} words, record ${held}`);
  }
}

for (const f of findings) console.error(f);
if (findings.length > 0) process.exitCode = 1;
