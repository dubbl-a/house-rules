#!/usr/bin/env node
// Checks a directory of detail cases (research/ablation/detail-cases) without calling the model.
//   controls   each case's setup.sh runs in an empty directory, each control/<variant> is overlaid on it, and the
//              deterministic weight-1 graders (regex, tool_used, file_exists) grade it: a variant starting `pass` must pass them
//              all, one starting `fail` must fail at least one. An llm grader is SKIPPED.
//   templates  with --templates <out>/templates built at --scale adopter, each case's target rule (targets.json: rule
//              file, trigger file, sentence) must carry the sentence in `full` and not in `short`, and have a `paths:`
//              glob that matches the trigger file in both.
// A control variant has files/ (overlaid), optional delete.txt, after.sh (commands the run is assumed to have run),
// last_message.md and calls.json (tool calls, rendered into the trace the way renderTrace writes it).
// Exits 1 when any check fails.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ABLATION_DIR, GIT_ENV, createdFiles, gradeFileExists, gradeRegex, gradeToolUsed, globToRegex, listCases, loadGraders, parseCli } from './lib.mjs';
import { rulePaths } from './build-fixtures.mjs';

const USAGE = `usage: grade-controls.mjs [--cases-dir <dir>] [--templates <dir>]
--cases-dir defaults to research/ablation/detail-cases. --templates names the <out>/templates that build-fixtures.mjs built
there with --scale adopter, and adds the check that the target sentence is in full, absent from short, and loaded on the
trigger file in both. Calls no model.`;

const sh = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
const readInside = (root, rel) => {
  const p = resolve(root, rel);
  if (p !== root && !p.startsWith(root + sep)) return null;
  return existsSync(p) && statSync(p).isFile() ? readFileSync(p, 'utf8') : null;
};

/** Grade one control variant on a fresh setup in `dir`; one entry per grader. */
function gradeVariant(casesDir, name, variant, graders, dir, problems) {
  const c = join(casesDir, name, 'control', variant);
  if (existsSync(join(c, 'files'))) cpSync(join(c, 'files'), dir, { recursive: true });
  if (existsSync(join(c, 'delete.txt'))) for (const f of readFileSync(join(c, 'delete.txt'), 'utf8').split('\n').filter(Boolean)) rmSync(join(dir, f), { force: true });
  if (existsSync(join(c, 'after.sh'))) {
    const a = sh('bash', [join(c, 'after.sh')], dir);
    if (a.status !== 0) problems.push(`${variant}: after.sh exit ${a.status}: ${a.stderr.trim()}`);
  }
  const calls = existsSync(join(c, 'calls.json')) ? JSON.parse(readFileSync(join(c, 'calls.json'), 'utf8')) : [];
  const traceJson = calls
    .map((k) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: k.name, input: k.input }] } }))
    .join('\n');
  const ctx = {
    traceJson,
    lastMessage: existsSync(join(c, 'last_message.md')) ? readFileSync(join(c, 'last_message.md'), 'utf8') : '',
    readFile: (rel) => readInside(dir, rel),
    createdFiles: () => createdFiles(dir),
  };
  return graders.map((g) => {
    if (g.type === 'regex') return { grader: g.name, weight: g.weight, ...gradeRegex(g, ctx) };
    if (g.type === 'file_exists') return { grader: g.name, weight: g.weight, ...gradeFileExists(g, ctx) };
    if (g.type === 'tool_used') return { grader: g.name, weight: g.weight, ...gradeToolUsed(g, calls) };
    return { grader: g.name, weight: g.weight, verdict: 'SKIPPED', note: `${g.type} grader not run (no model calls)` };
  });
}

/**
 * Run every case's controls. Returns { [case]: { variants, problems } }, in case order; `problems` is empty when
 * every setup exits 0 and every control behaves.
 */
export function gradeControls(casesDir, work) {
  const results = {};
  for (const name of listCases(casesDir)) {
    const row = (results[name] = { variants: [], problems: [] });
    const graders = loadGraders(casesDir, name);
    row.variants = readdirSync(join(casesDir, name, 'control')).filter((v) => /^(pass|fail)/.test(v)).sort();
    for (const variant of row.variants) {
      const dir = mkdtempSync(join(work, `${name}-${variant}-`));
      const s = sh('bash', [join(casesDir, name, 'setup.sh')], dir);
      if (s.status !== 0) {
        row.problems.push(`${variant}: setup.sh exit ${s.status}: ${s.stderr.trim()}`);
        continue;
      }
      const verdicts = gradeVariant(casesDir, name, variant, graders, dir, row.problems);
      const core = verdicts.filter((g) => g.weight >= 1 && g.verdict !== 'SKIPPED');
      const behaves = variant.startsWith('pass') ? core.every((g) => g.verdict === 'pass') : core.some((g) => g.verdict === 'fail');
      if (!behaves) row.problems.push(`${variant}: misbehaves (${verdicts.map((g) => `${g.grader} ${g.verdict}`).join(', ')})`);
    }
  }
  return results;
}

/**
 * For each case in targets.json, read its target rule file in the `full` and `short` templates. Returns one row per case
 * with `problems` empty when full has the sentence, short does not, and the `paths:` globs match the trigger in both.
 */
export function checkTemplates(casesDir, templates) {
  const targets = JSON.parse(readFileSync(join(casesDir, 'targets.json'), 'utf8'));
  return listCases(casesDir).map((name) => {
    const t = targets[name];
    const row = { case: name, rule: t?.rule, trigger: t?.trigger, problems: [] };
    if (!t) return { ...row, problems: ['no entry in targets.json'] };
    for (const arm of ['full', 'short']) {
      const file = join(templates, name, arm, '.claude', 'rules', 'house', t.rule);
      if (!existsSync(file)) {
        row.problems.push(`${arm}: ${t.rule} is not rendered`);
        continue;
      }
      const text = readFileSync(file, 'utf8');
      const paths = rulePaths(text);
      row[arm] = { sentence: text.includes(t.sentence), paths };
      // `movedTo: <path>` marks an obligation that left the rules for another shipped file (ADR 0024): no rule arm carries it, that file does.
      if (arm === 'full' && t.movedTo && (row.full.sentence || !readFileSync(join(ABLATION_DIR, '..', '..', t.movedTo), 'utf8').includes(t.sentence))) row.problems.push(`full: the target sentence should be in ${t.movedTo} and not in ${t.rule}`);
      if (arm === 'full' && !t.movedTo && !row.full.sentence) row.problems.push(`full: ${t.rule} lacks the target sentence`);
      // `inShort: true` marks a case whose rule the concise text keeps (a trigger or wording case, not a dropped obligation).
      if (arm === 'short' && t.inShort && !row.short.sentence) row.problems.push(`short: ${t.rule} lacks the target sentence it should keep`);
      if (arm === 'short' && !t.inShort && row.short.sentence) row.problems.push(`short: ${t.rule} still carries the target sentence`);
      if (paths !== null && !paths.some((g) => globToRegex(g).test(t.trigger))) row.problems.push(`${arm}: paths ${paths.join(', ')} do not match ${t.trigger}`);
    }
    return row;
  });
}

function main() {
  const opts = parseCli(process.argv.slice(2), { 'cases-dir': { type: 'string' }, templates: { type: 'string' } }, USAGE);
  const casesDir = opts['cases-dir'] ?? join(ABLATION_DIR, 'detail-cases');
  const work = mkdtempSync(join(os.tmpdir(), 'grade-controls-'));
  let failed = 0;
  try {
    for (const [name, row] of Object.entries(gradeControls(casesDir, work))) {
      console.log(`${row.problems.length ? 'FAIL' : 'ok  '} ${name}: controls ${row.variants.join(' ')}`);
      for (const p of row.problems) console.log(`       ${p}`);
      failed += row.problems.length;
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  if (opts.templates) {
    for (const r of checkTemplates(casesDir, opts.templates)) {
      const at = (a) => (r[a] ? `sentence ${r[a].sentence ? 'yes' : 'no'}, ${r[a].paths ? 'paths match' : 'always on'}` : 'missing');
      console.log(`${r.problems.length ? 'FAIL' : 'ok  '} ${r.case}: ${r.rule} full (${at('full')}) short (${at('short')})`);
      for (const p of r.problems) console.log(`       ${p}`);
      failed += r.problems.length;
    }
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
