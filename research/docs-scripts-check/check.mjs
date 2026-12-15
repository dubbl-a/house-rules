#!/usr/bin/env node
// Finds npm scripts that a README which lists scripts leaves out (#811).
//
//   node check.mjs --repo <path> [--rev <sha>]            one revision, default HEAD
//   node check.mjs --repo <path> [--rev <tip>] --history  every first-parent commit that added a script
//
// Reads through `git show`, so no checkout changes and the repo is never written.
//
// A README "lists scripts" when one block of it names at least LIST_MIN distinct
// scripts of the repo's own package.json, each as the lead of its line. A block is
// one fenced code block, one markdown table, or one run of list items (blank and
// indented lines between items do not end it). A line's lead is, in a fence, a
// leading `npm run <name>` (or `npm test`, `npm start`, `npm stop`, `npm restart`),
// after an optional `$ `; in a table row, the first cell; in a list item, its
// opening text. In a table row or list item the lead is a backticked `npm run <name>`,
// or a backticked bare `<name>`. A bullet that opens with a bold label and names a
// script later in its prose is not a lead, so a README that only mentions scripts in
// running text is not a list.
//
// A script is documented when the README names it anywhere as `npm run <name>`
// (or the short forms above), or as the backticked lead of a table row or list item.
// Scripts the README need not name are skipped: npm lifecycle hooks (prepare, install,
// publish, version and the like) and pre<x>/post<x> where <x> is itself a script.
//
// Exit: 0 every script documented, or no README list to hold the repo to (prints NO LIST);
// 1 a listed README misses a script; 2 NOT EVALUABLE (no README, no package.json, no
// scripts, unreadable). NOT EVALUABLE is never a pass.
import { spawnSync } from 'node:child_process';

const LIST_MIN = 3;
const RUN_BASES = new Set(['test', 'start', 'stop', 'restart']);
const LIFECYCLE = new Set([
  'prepare', 'prepublish', 'prepublishOnly', 'prepack', 'postpack',
  'preinstall', 'install', 'postinstall', 'preuninstall', 'uninstall', 'postuninstall',
  'publish', 'postpublish', 'preversion', 'version', 'postversion',
  'shrinkwrap', 'preshrinkwrap', 'postshrinkwrap', 'dependencies',
]);

const git = (repo, args) => {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout : null;
};

// Names a script may take in running text: `npm run a:b`, `npm test`. Trailing
// punctuation is shaved until the token is a real script, so "`npm run build.`" reads as build.
const resolveToken = (token, names) => {
  let t = token;
  while (t && !names.has(t)) t = /[.,;:)\]-]$/.test(t) ? t.slice(0, -1) : '';
  return t || null;
};
// `npm <word>` without `run` counts only for the four built-in run names.
const NPM_CMD = /\bnpm\s+(?:(?:run|run-script)\s+(?:--silent\s+|-s\s+)?([\w:.@/-]+)|(t|test|start|stop|restart)\b)/g;
const npmNames = (text, names) => {
  const out = [];
  for (const m of text.matchAll(NPM_CMD)) {
    const n = resolveToken(m[1] ?? (m[2] === 't' ? 'test' : m[2]), names);
    if (n) out.push(n);
  }
  return out;
};

// The script a table row or list item leads with, or null.
const leadName = (text, names) => {
  const t = text.trim();
  const tick = t.match(/^`([^`]+)`/);
  if (!tick) return /^npm\s/.test(t) ? npmNames(t, names)[0] ?? null : null;
  const inner = tick[1].trim();
  if (/^npm\s/.test(inner)) return npmNames(inner, names)[0] ?? null;
  return names.has(inner) ? inner : null;
};
const fenceLead = (line, names) => {
  const t = line.trim().replace(/^[$>]\s+/, '');
  return /^npm\s/.test(t) ? npmNames(t, names)[0] ?? null : null;
};

// Every block of the README with the own scripts its lines lead with.
export const readmeBlocks = (md, names) => {
  const lines = md.split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+|~~~+)/);
    if (fence) {
      const start = i;
      const found = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) {
        const n = fenceLead(lines[i], names);
        if (n) found.push(n);
        i++;
      }
      blocks.push({ kind: 'fence', from: start + 1, to: Math.min(i, lines.length - 1) + 1, found });
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const start = i;
      const found = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cell = lines[i].replace(/^\s*\|/, '').split('|')[0];
        const n = leadName(cell, names);
        if (n) found.push(n);
        i++;
      }
      blocks.push({ kind: 'table', from: start + 1, to: i, found });
      continue;
    }
    if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) {
      const start = i;
      const found = [];
      let last = i;
      while (i < lines.length) {
        const l = lines[i];
        const item = l.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
        if (item) {
          const n = leadName(item[1], names);
          if (n) found.push(n);
          last = i;
        } else if (l.trim() !== '' && !/^\s/.test(l)) break;
        i++;
      }
      blocks.push({ kind: 'list', from: start + 1, to: last + 1, found });
      i = last + 1;
      continue;
    }
    i++;
  }
  return blocks;
};

export const documentedNames = (md, names, blocks) => {
  const doc = new Set(npmNames(md, names));
  for (const b of blocks) if (b.kind !== 'fence') for (const n of b.found) doc.add(n);
  return doc;
};

// Scripts the README is expected to name.
export const expectedScripts = (scripts) => {
  const names = new Set(Object.keys(scripts));
  return [...names].filter((n) => {
    if (LIFECYCLE.has(n)) return false;
    const m = n.match(/^(?:pre|post)(.+)$/);
    if (m && (names.has(m[1]) || RUN_BASES.has(m[1]))) return false;
    return true;
  });
};

const readFileAt = (repo, rev, path) => git(repo, ['show', `${rev}:${path}`]);
const readmePathAt = (repo, rev) => {
  const ls = git(repo, ['ls-tree', '--name-only', rev]);
  if (ls === null) return null;
  return ls.split('\n').find((f) => /^readme(\.md|\.markdown|\.txt)?$/i.test(f)) ?? null;
};

// scripts object at a rev, or null when package.json is missing or unreadable.
const scriptsAt = (repo, rev) => {
  const raw = readFileAt(repo, rev, 'package.json');
  if (raw === null) return null;
  try {
    const s = JSON.parse(raw).scripts;
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return null;
  }
};

// { status: 'not-evaluable', reason } | { status: 'no-list' | 'complete' | 'missing', ... }
export const evaluate = (repo, rev) => {
  if (git(repo, ['rev-parse', '--verify', `${rev}^{commit}`]) === null) return { status: 'not-evaluable', reason: `no such revision ${rev}` };
  const scripts = scriptsAt(repo, rev);
  if (scripts === null) return { status: 'not-evaluable', reason: 'no readable package.json' };
  const readmePath = readmePathAt(repo, rev);
  if (!readmePath) return { status: 'not-evaluable', reason: 'no README' };
  const md = readFileAt(repo, rev, readmePath);
  if (md === null) return { status: 'not-evaluable', reason: 'README unreadable' };
  const expected = expectedScripts(scripts);
  if (expected.length === 0) return { status: 'not-evaluable', reason: 'package.json has no scripts to document' };
  const names = new Set(Object.keys(scripts));
  const blocks = readmeBlocks(md, names);
  const lists = blocks.filter((b) => new Set(b.found).size >= LIST_MIN);
  const documented = documentedNames(md, names, blocks);
  const base = { readmePath, scripts, expected, documented, lists };
  if (lists.length === 0) return { status: 'no-list', ...base };
  const missing = expected.filter((n) => !documented.has(n));
  return { status: missing.length ? 'missing' : 'complete', missing, ...base };
};

const arg = (flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const describeLists = (r) =>
  r.lists.map((b) => `${r.readmePath}:${b.from}-${b.to} ${b.kind} (${new Set(b.found).size} own scripts)`).join('; ');

const runOne = (repo, rev) => {
  const r = evaluate(repo, rev);
  if (r.status === 'not-evaluable') {
    console.log(`NOT EVALUABLE: ${r.reason}`);
    return 2;
  }
  if (r.status === 'no-list') {
    console.log(`NO LIST: ${r.readmePath} does not list scripts (${r.expected.length} scripts, no block names ${LIST_MIN} or more)`);
    return 0;
  }
  console.log(`LIST: ${describeLists(r)}`);
  for (const n of r.missing ?? []) console.log(`MISSING: ${n}\t${r.scripts[n]}`);
  console.log(r.missing.length ? `RESULT: ${r.missing.length} of ${r.expected.length} scripts missing from ${r.readmePath}` : `RESULT: all ${r.expected.length} scripts documented`);
  return r.missing.length ? 1 : 0;
};

// One row per script a commit added: sha, name, state (no-list, listed-and-added, flagged-*),
// coverage, note, command. State says whether a README list stood, whether the commit
// documented it, and whether a later commit did.
const runHistory = (repo, tip) => {
  const log = git(repo, ['log', '--first-parent', '--reverse', '--format=%H', tip, '--', 'package.json']);
  if (log === null) {
    console.log('NOT EVALUABLE: git log failed');
    return 2;
  }
  const tipEval = evaluate(repo, tip);
  const tipScripts = scriptsAt(repo, tip) ?? {};
  const tipDoc = tipEval.documented ?? new Set();
  let baseline = 0;
  const counts = { 'no-list': 0, 'listed-and-added': 0, 'flagged-fixed-later': 0, 'flagged-still-missing': 0, 'flagged-removed': 0, 'not-evaluable': 0 };
  for (const c of log.split('\n').filter(Boolean)) {
    const parent = git(repo, ['rev-parse', '--verify', `${c}^`])?.trim();
    const prev = parent ? scriptsAt(repo, parent) : null;
    const cur = scriptsAt(repo, c);
    if (!prev || !cur) {
      baseline++;
      continue;
    }
    const added = expectedScripts(cur).filter((n) => !(n in prev));
    if (added.length === 0) continue;
    const r = evaluate(repo, c);
    for (const n of added) {
      let state;
      let note = '';
      if (r.status === 'not-evaluable') state = 'not-evaluable';
      else if (r.status === 'no-list') state = 'no-list';
      else if (r.documented.has(n)) state = 'listed-and-added';
      else if (!(n in tipScripts)) state = 'flagged-removed';
      else if (tipDoc.has(n)) {
        state = 'flagged-fixed-later';
        const later = git(repo, ['log', '--first-parent', '--reverse', '--format=%H', `${c}..${tip}`, '--', 'README.md', 'README', 'readme.md'])
          ?.split('\n').filter(Boolean) ?? [];
        const fix = later.find((d) => evaluate(repo, d).documented?.has(n));
        if (fix) note = `${git(repo, ['rev-list', '--first-parent', '--count', `${c}..${fix}`]).trim()} commits later (${fix.slice(0, 7)})`;
      } else state = 'flagged-still-missing';
      counts[state]++;
      // Share of the other scripts the README named at this commit: a list covering a few of
      // many is a quickstart, one covering most is a claim to be complete.
      const others = r.expected?.filter((x) => !added.includes(x)) ?? [];
      const cov = r.documented ? `${others.filter((x) => r.documented.has(x)).length}/${others.length}` : '';
      console.log([c.slice(0, 7), n, state, cov, note, cur[n]].join('\t'));
    }
  }
  console.log(`SUMMARY: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ')} baseline-commits-skipped=${baseline}`);
  return 0;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const repo = arg('--repo');
  if (!repo) {
    console.error('usage: check.mjs --repo <path> [--rev <sha>] [--history]');
    process.exit(2);
  }
  const rev = arg('--rev') ?? 'HEAD';
  process.exit(process.argv.includes('--history') ? runHistory(repo, rev) : runOne(repo, rev));
}
