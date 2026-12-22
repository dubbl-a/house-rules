#!/usr/bin/env node
// Scores a graded run by instruction instead of by case, for research/ablation/harder-cases: a grader's name starts with the
// id it serves (`demoted-2-tally-printed`), and an instruction passes in a run when every one of its graders there does.
// `base-` graders (was the work done) are listed apart and decide nothing. Reads <out>/runs.jsonl and <out>/grades.jsonl.
// Verdict, from research/ablation/2026-12-21-harder-tasks-plan.md: 0 misses is a candidate, 1 is run again, 2 or more stays.
// A run with a missing or unreadable grade counts as NOT EVALUATED, and an instruction with one gets no verdict. Never calls the model.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCli, readJsonl } from './lib.mjs';

const USAGE = `usage: by-instruction.mjs --out <dir>
Prints, for each instruction id, runs and misses per case, its verdict, and the run ids to read.`;

/** The id a grader serves: `demoted-2-tally-printed` is `demoted-2`, `base-done` is `base`; null when it has neither form. */
export const idOf = (grader) => grader.match(/^(base)-|^([a-z]+-\d+)(?:-|$)/)?.slice(1).find(Boolean) ?? null;

/**
 * One entry per instruction, in id order: `{ id, runs, misses, notEvaluated, cases, missed, verdict }`. The last grade of a run
 * and grader counts, since grade.mjs appends. `verdict` is null for `base` and while any run is not evaluated.
 */
export function byInstruction(runs, grades) {
  const last = new Map();
  for (const g of grades) last.set(`${g.runId}/${g.grader}`, g);
  const perRun = new Map();
  for (const g of last.values()) {
    const id = idOf(g.grader);
    if (!id) throw new Error(`grader ${g.grader} (${g.case}) names no instruction: start its file name with an id or with base-`);
    const key = `${id}/${g.runId}`;
    if (!perRun.has(key)) perRun.set(key, { id, runId: g.runId, case: g.case, verdicts: [] });
    perRun.get(key).verdicts.push(g.verdict);
  }
  const known = new Set(runs.map((r) => r.runId));
  const graded = new Set([...last.values()].map((g) => g.runId));
  const ungraded = [...known].filter((r) => !graded.has(r));
  if (ungraded.length) throw new Error(`${ungraded.length} runs have no grade (${ungraded.slice(0, 5).join(', ')}): run grade.mjs first`);
  const out = new Map();
  for (const p of perRun.values()) {
    if (!out.has(p.id)) out.set(p.id, { id: p.id, runs: 0, misses: 0, notEvaluated: 0, cases: {}, missed: [] });
    const o = out.get(p.id);
    const c = (o.cases[p.case] ??= { runs: 0, misses: 0 });
    if (p.verdicts.some((v) => v !== 'pass' && v !== 'fail')) {
      o.notEvaluated++;
      continue;
    }
    o.runs++;
    c.runs++;
    if (p.verdicts.includes('fail')) {
      o.misses++;
      c.misses++;
      o.missed.push({ case: p.case, runId: p.runId });
    }
  }
  const verdict = (o) => (o.id === 'base' || o.notEvaluated ? null : o.misses === 0 ? 'candidate' : o.misses === 1 ? 'run again' : 'stays');
  return [...out.values()].map((o) => ({ ...o, verdict: verdict(o) })).sort((a, b) => a.id.localeCompare(b.id));
}

function main() {
  const opts = parseCli(process.argv.slice(2), { out: { type: 'string' } }, USAGE);
  if (!opts.out) {
    process.stderr.write(`--out is required\n${USAGE}\n`);
    process.exit(2);
  }
  for (const o of byInstruction(readJsonl(join(opts.out, 'runs.jsonl')), readJsonl(join(opts.out, 'grades.jsonl')))) {
    const cases = Object.entries(o.cases).map(([c, n]) => `${c} ${n.misses} of ${n.runs}`).join(', ');
    const note = o.notEvaluated ? `, ${o.notEvaluated} NOT EVALUATED` : '';
    console.log(`${o.id}: ${o.misses} missed of ${o.runs}${note}${o.verdict ? ` -> ${o.verdict}` : ''}  (${cases})`);
    if (o.missed.length) console.log(`  read: ${o.missed.map((m) => `${m.case}/${m.runId}`).join(' ')}`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
