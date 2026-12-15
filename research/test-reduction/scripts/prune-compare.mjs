#!/usr/bin/env node
// Compares the mutants two StrykerJS reports detect (status Killed or Timeout) and lists each
// one detected before and not after. Mutants are keyed by file, start and end location,
// mutator and replacement, never by id: ids are assigned per run and drift between runs.
// Exit 1 when any detection is lost, 0 when none is. Reads the two reports, writes nothing.
import { readFileSync } from 'node:fs';

const USAGE = `usage: prune-compare.mjs <before.json> <after.json>
  --help  print this and exit`;

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}
const flag = args.find((a) => a.startsWith('-'));
if (flag || args.length !== 2) {
  console.error(`${flag ? `unknown flag ${flag}` : 'expected <before.json> and <after.json>'}\n${USAGE}`);
  process.exit(2);
}

const DETECTED = new Set(['Killed', 'Timeout']);

// key -> { detected: count of detected mutants, statuses: every status seen }
function load(file) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  if (report.files === null || typeof report.files !== 'object') {
    console.error(`${file}: no files object, not a Stryker report`);
    process.exit(2);
  }
  const byKey = new Map();
  for (const [name, fr] of Object.entries(report.files)) {
    for (const m of fr.mutants ?? []) {
      const { start, end } = m.location;
      const key = `${name}:${start.line}:${start.column}-${end.line}:${end.column} ${m.mutatorName} => ${m.replacement ?? ''}`;
      if (!byKey.has(key)) byKey.set(key, { detected: 0, statuses: [] });
      const e = byKey.get(key);
      if (DETECTED.has(m.status)) e.detected++;
      e.statuses.push(m.status);
    }
  }
  if (!byKey.size) {
    console.error(`${file}: no mutants, so nothing to compare`);
    process.exit(2);
  }
  return byKey;
}

const before = load(args[0]);
const after = load(args[1]);
const total = (map) => [...map.values()].reduce((n, e) => n + e.detected, 0);

console.log(`detected before: ${total(before)}`);
console.log(`detected after: ${total(after)}`);

// A key repeated in a report counts per mutant, so a lost duplicate shows as a lost detection.
let lost = 0;
for (const [key, b] of before) {
  const a = after.get(key);
  const gap = b.detected - (a?.detected ?? 0);
  if (gap > 0) {
    lost += gap;
    console.log(`LOST ${key} (${b.statuses.join('/')} -> ${a ? a.statuses.join('/') : 'missing'})`);
  }
}

if (lost) {
  console.log(`${lost} lost`);
  process.exit(1);
}
console.log('0 lost');
