#!/usr/bin/env node
// Counts how fast tests grow in first-parent changes that touch a test file (#746).
// First-parent with merges kept: a change landed through a merge commit is its diff
// against the first parent, and dropping merges loses it (#710).
// Reads git history, prints JSON, writes nothing.
import { execFileSync } from 'node:child_process';

const USAGE = `usage: growth-count.mjs [--apart <sha>]... <spec>...
  <alias>=<repo>:<from>..<to>    one window: the changes in the range
  <alias>=<repo>@<start>..<ref>  two windows: after = start..ref, before = the same length of
                                 time ending at start. The start commit is in neither.
  --apart <sha>  keep this change out of the totals and list it under "apart" (repeatable)
  --help         print this and exit
"pooled" adds up each window across the specs, counting a change two repos share (same author time and title) once.`;

// Matches the 2026-12-13 baseline on #710 (0.57, 0.44 and 0.31): SQL is left out,
// and a helper under tests/ is test code although only a *.test.* file makes a change count.
const CODE = /\.(mjs|cjs|js|jsx|ts|tsx|mts|py|sh|astro)$/;
const TEST_FILE = /\.test\./;
const TEST_CODE = /\.test\.|(^|\/)tests?\//;
// Declaration lines, as in the baseline: a table case or it.each counts once or not at all.
const DECLARATION = /^\s*(it|test)\(/;
// What that misses, reported beside it as added lines: a table (.each) or a test declared in a loop.
const TABLE = /^\s*(?:(?:it|test|describe)\.each\b|for\b.*\b(?:it|test)\()/;
const DAY = 86_400_000;

function fail(msg) {
  console.error(`${msg}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { apart: [], specs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      console.log(USAGE);
      process.exit(0);
    } else if (a === '--apart') {
      const v = argv[++i];
      if (!/^[0-9a-f]{7,40}$/.test(v ?? '')) fail('--apart needs a commit sha of 7 characters or more');
      opts.apart.push(v);
    } else if (a.startsWith('-')) {
      fail(`unknown flag ${a}`);
    } else {
      const m = a.match(/^([^=]+)=(.+)([@:])([^@:]+?)\.\.([^@:]+)$/);
      if (!m) fail(`bad spec ${a}`);
      const [, alias, repo, form, from, to] = m;
      opts.specs.push({ alias, repo, around: form === '@', from, to });
    }
  }
  if (!opts.specs.length) fail('missing <spec>');
  return opts;
}

const git = (repo, args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 29 });

// The test-touching changes of a revision range, each with its counts.
function changes(repo, revs) {
  const out = git(repo, [
    'log', '--first-parent', '--diff-merges=first-parent', '-p', '-U0', '--find-renames',
    '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/',
    '--format=%x01%H%x00%aI%x00%cI%x00%s', ...revs,
  ]);
  const all = [];
  let change = null;
  let file = '';
  let inHunk = false;
  for (const line of out.split('\n')) {
    if (line.startsWith('\x01')) {
      const [sha, authored, date, title] = line.slice(1).split('\0');
      change = { sha, authored, date, title, touches: false, added: 0, removed: 0, tableLines: 0, testLines: 0, codeLines: 0 };
      all.push(change);
      inHunk = false;
    } else if (line.startsWith('diff --git ')) {
      file = line.slice(line.lastIndexOf(' b/') + 3).replace(/"$/, '');
      change.touches ||= TEST_FILE.test(file);
      inHunk = false;
    } else if (line.startsWith('@@')) {
      inHunk = true;
    } else if (inHunk && (line[0] === '+' || line[0] === '-')) {
      if (CODE.test(file)) {
        change.codeLines++;
        if (TEST_CODE.test(file)) change.testLines++;
      }
      if (TEST_FILE.test(file) && DECLARATION.test(line.slice(1))) change[line[0] === '+' ? 'added' : 'removed']++;
      if (TEST_FILE.test(file) && line[0] === '+' && TABLE.test(line.slice(1))) change.tableLines++;
    }
  }
  return all.filter((c) => c.touches).map(({ touches, ...c }) => c);
}

const ratio = (a, b) => (b ? Math.round((a / b) * 10000) / 10000 : null);

function summarize(list) {
  const sum = (key) => list.reduce((n, c) => n + c[key], 0);
  const sorted = list.map((c) => c.added).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = !sorted.length ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const [added, removed, tableLines, testLines, codeLines] = ['added', 'removed', 'tableLines', 'testLines', 'codeLines'].map(sum);
  return {
    changes: list.length, added, mean: ratio(added, list.length), median,
    removed, removedShare: ratio(removed, added),
    zeroAdded: list.filter((c) => c.added === 0).length,
    tenPlus: list.filter((c) => c.added >= 10).length,
    tableLines, testLines, codeLines, testLineShare: ratio(testLines, codeLines),
  };
}

const { apart, specs } = parseArgs(process.argv.slice(2));
const matched = new Set();
const isApart = (c) => {
  const hit = apart.find((sha) => c.sha.startsWith(sha));
  if (hit) matched.add(hit);
  return Boolean(hit);
};

function window(list) {
  const aside = list.filter(isApart);
  const kept = list.filter((c) => !aside.includes(c));
  return { summary: summarize(kept), withApart: summarize(list), apart: aside, changes: kept };
}

const repos = {};
const pooled = {};
const pool = (side, list) => {
  pooled[side] ??= new Map();
  for (const c of list) pooled[side].set(`${c.authored}\0${c.title}`, c);
};
for (const { alias, repo, around, from, to } of specs) {
  if (!around) {
    const list = changes(repo, [`${from}..${to}`]);
    repos[alias] = { window: window(list) };
    pool('window', list);
    continue;
  }
  const dateOf = (rev) => Date.parse(git(repo, ['log', '-1', '--format=%cI', rev, '--']).trim());
  const start = dateOf(from);
  const length = dateOf(to) - start;
  const lists = {
    before: changes(repo, [`--since=${new Date(start - length).toISOString()}`, `${from}^`]),
    after: changes(repo, [`${from}..${to}`]),
  };
  repos[alias] = { days: Math.round((length / DAY) * 10) / 10, before: window(lists.before), after: window(lists.after) };
  pool('before', lists.before);
  pool('after', lists.after);
}

const unmatched = apart.filter((sha) => !matched.has(sha));
if (unmatched.length) fail(`--apart matches no change in any window: ${unmatched.join(', ')}`);

const totals = Object.entries(pooled).map(([side, list]) => {
  const { summary, withApart } = window([...list.values()]);
  return [side, { summary, withApart }];
});
console.log(JSON.stringify({ repos, pooled: Object.fromEntries(totals) }, null, 2));
