#!/usr/bin/env node
// Draws the order of rules for the held-out tasks (research/ablation/2026-12-21-held-out-plan.md): every rule heading in a
// rendered all-rules.md, less the seven other trials already use, shuffled with a seed. Prints one numbered line per rule.
// It picks nothing: which rules in that order become tasks, and why the others do not, is written by hand in
// research/ablation/held-out-cases/INDEX.md. Never calls the model.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseCli, shuffle } from './lib.mjs';

const USAGE = `usage: held-out-draw.mjs --list <file> [--seed 811]
<file> is the all-rules.md of a \`list\` template built at adopter scale:
  build-fixtures.mjs --out <dir> --scale adopter --cases docs-ride-along
  <dir>/templates/docs-ride-along/list/.claude/rules/house/all-rules.md
Prints the drawn order. Refuses a list that lacks one of the rules it leaves out.`;

// The rules behind the five main tasks, then the two that step 5 of #810 tests.
export const LEFT_OUT = [
  'Default to a dry run and require an explicit flag to write',
  'Quarantine model output until a human moves it',
  'Report NOT EVALUABLE and NOT MEASURED rather than a fabricated zero',
  'Set the model explicitly on every subagent and workflow agent',
  'Ship the docs and changelog edit in the same PR as the change',
  'Prove a check can fail before trusting that it passed',
  'Verify the served artifact, not the source',
];

/** The drawn order of `{ file, heading }` for a rendered list, the left-out rules removed first. */
export function draw(listText, seed) {
  const rules = [];
  let file = null;
  for (const line of listText.split('\n')) {
    if (line.startsWith('### ')) file = line.slice(4).trim();
    else if (file && line.startsWith('- ')) rules.push({ file, heading: line.slice(2).trim() });
  }
  for (const h of LEFT_OUT) {
    const n = rules.filter((r) => r.heading === h).length;
    if (n !== 1) throw new Error(`the list holds "${h}" ${n} times, expected once; if the rule was reworded, update LEFT_OUT`);
  }
  return { total: rules.length, order: shuffle(rules.filter((r) => !LEFT_OUT.includes(r.heading)), seed) };
}

function main() {
  const opts = parseCli(process.argv.slice(2), { list: { type: 'string' }, seed: { type: 'string', numeric: true } }, USAGE);
  if (!opts.list) {
    process.stderr.write(`--list is required\n${USAGE}\n`);
    process.exit(2);
  }
  const seed = opts.seed ?? 811;
  const { total, order } = draw(readFileSync(opts.list, 'utf8'), seed);
  console.log(`${total} headings, ${LEFT_OUT.length} left out, ${order.length} shuffled with seed ${seed}`);
  order.forEach((r, i) => console.log(`${i + 1}. ${r.heading} (${r.file})`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
