#!/usr/bin/env node
// Builds a test deletion list from a StrykerJS JSON report (mutation-testing-report-schema).
// Buckets per test: A sole killer of a mutant, B kills only mutants others also kill,
// C runs mutated code and kills nothing, D runs no mutated code. A greedy set cover keeps
// every A plus enough B to keep each killed mutant killed; the unchosen B is the list.
// Reads the report, writes the list file, touches nothing else.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const USAGE = `usage: prune-list.mjs <report.json> [--keep <glob>]... [--out list.json]
  --keep <glob>  never list a test whose file matches the glob (repeatable)
  --out <path>   where to write the list (default list.json in the working directory)
  --help         print this and exit`;

function fail(msg) {
  console.error(`${msg}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { report: null, keep: [], out: 'list.json' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      console.log(USAGE);
      process.exit(0);
    } else if (a === '--keep' || a === '--out') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) fail(`${a} needs a value`);
      if (a === '--keep') opts.keep.push(v);
      else opts.out = v;
    } else if (a.startsWith('-')) {
      fail(`unknown flag ${a}`);
    } else if (opts.report === null) {
      opts.report = a;
    } else {
      fail(`stray argument ${a}`);
    }
  }
  if (opts.report === null) fail('missing <report.json>');
  return opts;
}

// path.matchesGlob exists from Node 22; the fallback covers ** and * only.
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else re += '.*';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function makeMatcher(globs) {
  const norm = (p) => p.split(path.sep).join('/');
  if (typeof path.matchesGlob === 'function') {
    return (file) => globs.some((g) => path.matchesGlob(norm(file), g));
  }
  const res = globs.map(globToRegExp);
  return (file) => res.some((re) => re.test(norm(file)));
}

const { report: reportPath, keep, out } = parseArgs(process.argv.slice(2));
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const isKept = makeMatcher(keep);
// A glob that matches no test file is a typo that would list tests the caller meant to keep.
const unmatched = keep.filter((g) => !Object.keys(report.testFiles ?? {}).some((f) => makeMatcher([g])(f)));
if (unmatched.length) {
  console.error(`--keep matches no test file in the report: ${unmatched.join(', ')}`);
  process.exit(2);
}

// Tests by id, then regrouped into declarations (file + start line).
const testsById = new Map();
for (const [file, tf] of Object.entries(report.testFiles ?? {})) {
  for (const t of tf.tests ?? []) {
    testsById.set(t.id, { id: t.id, name: t.name, file, line: t.location?.start?.line ?? null });
  }
}

// Killed mutants and who kills / covers them. Timeout has no killer to attribute, so each
// one is kept in view as the list of tests covering it, for the check after the cover.
const killedBy = new Map();
const coveredIds = new Set();
const timeouts = [];
let killedNoKiller = 0;
for (const [file, fr] of Object.entries(report.files ?? {})) {
  for (const m of fr.mutants ?? []) {
    const mk = `${file}\0${m.id}`;
    for (const id of m.coveredBy ?? []) coveredIds.add(id);
    if (m.status === 'Timeout') timeouts.push(m.coveredBy ?? []);
    if (m.status === 'Killed') {
      // A kill with no recorded killer is protected like a Timeout: keep one coverer.
      if (!m.killedBy?.length) { killedNoKiller++; timeouts.push(m.coveredBy ?? []); }
      const killers = [...new Set(m.killedBy ?? [])].filter((id) => testsById.has(id));
      if (killers.length) killedBy.set(mk, killers);
    }
  }
}
const killsOf = new Map();
const soleKillers = new Set();
for (const [mk, killers] of killedBy) {
  if (killers.length === 1) soleKillers.add(killers[0]);
  for (const id of killers) {
    if (!killsOf.has(id)) killsOf.set(id, new Set());
    killsOf.get(id).add(mk);
  }
}

// Declarations. A test with no location stands alone, keyed by its id.
const decls = new Map();
const declOf = new Map();
for (const t of testsById.values()) {
  const key = t.line === null ? `${t.file}\0id:${t.id}` : `${t.file}\0${t.line}`;
  if (!decls.has(key)) decls.set(key, { file: t.file, line: t.line, tests: [] });
  decls.get(key).tests.push(t);
  declOf.set(t.id, decls.get(key));
}

const counts = {
  declarationsInReport: decls.size,
  A: 0, B: 0, C: 0, D: 0,
  listed: 0,
  keptByGlob: 0,
  multiCaseSkipped: 0,
  noLocationSkipped: 0,
  killedNoKiller,
  timeoutUnlisted: 0,
};
const fixedCovered = new Set();
const candidates = [];
for (const d of decls.values()) {
  const ids = d.tests.map((t) => t.id);
  d.kills = new Set(ids.flatMap((id) => [...(killsOf.get(id) ?? [])]));
  const bucket = ids.some((id) => soleKillers.has(id)) ? 'A'
    : d.kills.size ? 'B'
      : ids.some((id) => coveredIds.has(id)) ? 'C' : 'D';
  counts[bucket]++;
  // The skip counts cover only B declarations: A, C and D are kept anyway.
  if (bucket === 'B' && d.tests.length > 1) counts.multiCaseSkipped++;
  else if (bucket === 'B' && d.line === null) counts.noLocationSkipped++;
  else if (bucket === 'B' && isKept(d.file)) counts.keptByGlob++;
  else if (bucket === 'B') {
    candidates.push(d);
    continue;
  }
  for (const mk of d.kills) fixedCovered.add(mk);
}

// Greedy cover of what the always-kept declarations leave uncovered.
const uncovered = new Set([...killedBy.keys()].filter((mk) => !fixedCovered.has(mk)));
const order = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);
candidates.sort(order);
const chosen = new Set();
while (uncovered.size) {
  let best = null;
  let bestGain = 0;
  for (const d of candidates) {
    if (chosen.has(d)) continue;
    let gain = 0;
    for (const mk of d.kills) if (uncovered.has(mk)) gain++;
    if (gain > bestGain) {
      best = d;
      bestGain = gain;
    }
  }
  if (!best) break;
  chosen.add(best);
  for (const mk of best.kills) uncovered.delete(mk);
}

// A Timeout mutant records no killer, so the cover never protected it. Keep at least one
// declaration that covers it: when every coverer is listed, unlist the earliest by file and line.
const listedDecls = new Set(candidates.filter((d) => !chosen.has(d)));
for (const covered of timeouts) {
  const coverers = [...new Set(covered.map((id) => declOf.get(id)).filter(Boolean))].sort(order);
  if (coverers.length && coverers.every((d) => listedDecls.has(d))) {
    listedDecls.delete(coverers[0]);
    counts.timeoutUnlisted++;
  }
}

const list = candidates
  .filter((d) => listedDecls.has(d))
  .map((d) =>({ file: d.file, line: d.line, name: d.tests[0].name, testId: d.tests[0].id }));
counts.listed = list.length;
const sharePct = counts.declarationsInReport
  ? Math.round((list.length / counts.declarationsInReport) * 10000) / 100
  : 0;

writeFileSync(out, `${JSON.stringify({ list, counts, sharePct }, null, 2)}\n`);
console.log(JSON.stringify(counts));
console.log(`sharePct ${sharePct}`);
console.log(`wrote ${out}`);
