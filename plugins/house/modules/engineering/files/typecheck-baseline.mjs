#!/usr/bin/env node
// scripts/house/typecheck-baseline.mjs
//
// Type-checks a repo's existing JavaScript in place (tsc with checkJs) and
// gates only on errors that are new. A repo that turns checkJs on meets
// hundreds of old errors at once; this holds them in a per-file baseline so
// the check can gate from the first day, and a file that gains an error fails
// while the old ones are paid down. Opt-in: house.json's
// modules.engineering.config.typecheckJs scaffolds the tsconfig it runs.
//
// The failure class it exists for: a type check that cannot run reporting a
// pass. A missing tsc, a missing project file, a config error, or tsc failing
// with no error it could parse is exit 2, never 0.
//
// Usage:
//   node scripts/house/typecheck-baseline.mjs [--project <path>] [--baseline <path>]
//                                             [--tsc <path>] [--init | --update]
//   Defaults: --project tsconfig.checkjs.json, --baseline .house/typecheck-baseline.tsv,
//   --tsc node_modules/.bin/tsc, each relative to the current directory, which
//   is taken as the repo root (an npm script runs there).
//
//   (no flag)  run tsc and compare each file's error count with the baseline
//   --init     write the baseline from this run; refuses when it already exists
//   --update   lower counts that fell and drop entries at zero or whose file is
//              gone; never raises a count or adds a file
//
// Baseline: one `count<TAB>path` line per file, sorted by path, under a `#`
// header. A file not listed counts as 0; a missing baseline file is all zeros.
// A count is raised only by hand, with the reason in the commit.
//
// Exit: 0 every file at or under its baseline, 1 a file above it (its errors
// are printed), 2 the check could not run or a bad baseline line.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, relative, resolve, sep } from 'node:path';

const USAGE = 'usage: node scripts/house/typecheck-baseline.mjs [--project <path>] [--baseline <path>] [--tsc <path>] [--init | --update]';
const HEADER = [
  '# typecheck baseline: count<TAB>path, the tsc errors each file is allowed.',
  '# Written by scripts/house/typecheck-baseline.mjs; --update only lowers it.',
  '# Raise a count by hand, with the reason in the commit.',
];
const ERROR_LINE = /^(.+?)\((\d+),(\d+)\): error (TS\d+): /;

/** @returns {never} */
function fail(msg) {
  process.stderr.write(`typecheck-baseline: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { project: 'tsconfig.checkjs.json', baseline: '.house/typecheck-baseline.tsv', tsc: 'node_modules/.bin/tsc', mode: 'check' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { console.log(USAGE); process.exit(0); }
    if (a === '--init' || a === '--update') {
      if (opts.mode !== 'check') fail(`--init and --update cannot be combined\n${USAGE}`);
      opts.mode = a.slice(2);
      continue;
    }
    const m = a.match(/^--(project|baseline|tsc)(?:=(.*))?$/);
    if (!m) fail(`unknown argument ${JSON.stringify(a)}\n${USAGE}`);
    const value = m[2] !== undefined ? m[2] : argv[++i];
    if (!value) fail(`--${m[1]} needs a path\n${USAGE}`);
    opts[m[1]] = value;
  }
  return opts;
}

function toRepoPath(root, p) {
  return relative(root, resolve(root, p)).split(sep).join('/');
}

/** @returns {Map<string, number>} */
function readBaseline(path) {
  const counts = new Map();
  if (!existsSync(path)) return counts;
  readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const m = line.match(/^(\d+)\t(.+)$/);
    if (!m) fail(`${path}:${i + 1} is not \`count<TAB>path\`: ${JSON.stringify(line)}`);
    counts.set(m[2], Number(m[1]));
  });
  return counts;
}

/** @param {Map<string, number>} counts */
function writeBaseline(path, counts) {
  const lines = [...counts].filter(([, n]) => n > 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([p, n]) => `${n}\t${p}`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${[...HEADER, ...lines].join('\n')}\n`, 'utf8');
}

function runTsc(root, opts) {
  const tsc = resolve(root, opts.tsc);
  if (!existsSync(tsc)) fail(`tsc not found at ${opts.tsc} (cwd ${root}). Install typescript as a pinned dev dependency (npm install --save-dev --save-exact typescript), or pass --tsc <path>. Nothing was checked.`);
  const project = resolve(root, opts.project);
  if (!existsSync(project)) fail(`project file ${opts.project} not found (cwd ${root}). Turn on modules.engineering.config.typecheckJs and run \`house render --apply\` to scaffold it, or pass --project <path>. Nothing was checked.`);
  const res = spawnSync(tsc, ['-p', project, '--noEmit', '--pretty', 'false'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (res.error) fail(`could not run ${opts.tsc}: ${res.error.message}. Nothing was checked.`);
  const out = `${res.stdout || ''}${res.stderr || ''}`;
  const projectPath = toRepoPath(root, opts.project);
  /** @type {Map<string, string[]>} */
  const errors = new Map();
  const configErrors = [];
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(ERROR_LINE);
    if (m) {
      const file = toRepoPath(root, m[1]);
      // An error located in the project file, or in any other .json file (a
      // tsconfig it extends), is a config error, not code: checkJs may never
      // have turned on, so counting it against a .json file would baseline it.
      if (file === projectPath || file.endsWith('.json')) { configErrors.push(line); continue; }
      errors.set(file, [...(errors.get(file) || []), line]);
    } else if (/\berror TS\d+:/.test(line)) {
      configErrors.push(line);
    }
  }
  if (configErrors.length) fail(`tsc reported a configuration error, so no file was checked:\n${configErrors.join('\n')}`);
  if (res.signal) fail(`tsc was ended by ${res.signal}, so the run is incomplete and nothing was checked:\n${out.trim()}`);
  if (res.status !== 0 && errors.size === 0) fail(`tsc exited ${res.status ?? res.signal} with no error it could parse, so nothing was checked:\n${out.trim()}`);
  return errors;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  const baselinePath = resolve(root, opts.baseline);
  if (opts.mode === 'init' && existsSync(baselinePath)) fail(`${opts.baseline} already exists; --init writes a first baseline only. Use --update to lower it, or delete it to start over.`);
  const errors = runTsc(root, opts);
  /** @type {Map<string, number>} */
  const counts = new Map([...errors].map(([f, lines]) => [f, lines.length]));
  const total = [...counts.values()].reduce((a, b) => a + b, 0);

  if (opts.mode === 'init') {
    writeBaseline(baselinePath, counts);
    console.log(`typecheck-baseline: wrote ${opts.baseline}: ${total} error(s) in ${counts.size} file(s). Commit it.`);
    return;
  }

  const baseline = readBaseline(baselinePath);
  const over = [...counts].filter(([f, n]) => n > (baseline.get(f) ?? 0)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const under = [...baseline].filter(([f, n]) => (counts.get(f) ?? 0) < n);

  if (opts.mode === 'update' && under.length) {
    const lowered = new Map([...baseline].map(([f, n]) => [f, Math.min(n, counts.get(f) ?? 0)]));
    writeBaseline(baselinePath, lowered);
    console.log(`typecheck-baseline: lowered ${opts.baseline} for ${under.length} file(s).`);
  }

  if (over.length) {
    for (const [f, n] of over) {
      console.log(`\n${f}: ${n} error(s), baseline ${baseline.get(f) ?? 0}`);
      for (const line of errors.get(f) || []) console.log(`  ${line}`);
    }
    console.log(`\ntypecheck-baseline: ${over.length} file(s) above the baseline in ${opts.baseline}. Fix the new errors; a deliberate raise is a hand edit of that file, with the reason in the commit.`);
    process.exit(1);
  }

  const baseTotal = [...baseline.values()].reduce((a, b) => a + b, 0);
  console.log(`typecheck-baseline: no file above the baseline (${baseTotal} baselined error(s) in ${baseline.size} file(s); ${total} now in ${counts.size}).`);
  if (opts.mode !== 'update' && under.length) console.log(`typecheck-baseline: ${under.length} file(s) are under their baseline; run with --update to tighten it.`);
}

main();
