import '../tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox, run, houseJson, writeUntracked } from './helpers.mjs';

// ADR 0026: when root CLAUDE.md imports AGENTS.md, the three checks that read
// the root file by the name CLAUDE.md (rules table, TODO scan, length budget)
// also read AGENTS.md outside the house-managed block. Each runs through the
// real checker entry point; a crash prints no JSON, so every caller fails on it.
const IMPORT = '# Repo\n\n@AGENTS.md\n';
const NO_IMPORT = '# Repo\n\nSee AGENTS.md.\n';
const BEGIN = '<!-- house-managed:begin v0.0.0 DO NOT EDIT between these markers -->';
const END = '<!-- house-managed:end -->';
const block = (...lines) => [BEGIN, ...lines, END].join('\n');
const rule = (...globs) => `---\npaths:\n${globs.map((g) => `  - "${g}"`).join('\n')}\n---\n\n# Rule\n`;
const STALE_ROW = '| `.claude/rules/house/docs.md` | `old/**` | docs |';
const base = { '.claude/rules/house/docs.md': rule('README.md', 'docs/**'), 'README.md': 'x\n', 'docs/a.md': 'x\n' };
const lines = (n) => Array.from({ length: n }, (_, i) => `Line ${i + 1}.`);

const parsed = (dir, only) => {
  const { json, out } = run(dir, [`--only=${only}`, '--json']);
  assert.notEqual(json, null, `checker output did not parse: ${out}`);
  return json;
};
const findings = (dir, only, kind) => parsed(dir, only).findings.filter((f) => f.kind === kind);
const lengthWarnings = (dir) => parsed(dir, 'lengths').warnings.filter((w) => w.path === 'CLAUDE.md');
const withLimits = (limits) => houseJson({ modules: { docs: { enabled: true, config: { lengthLimits: limits } } } });

test('agents import: a stale rules-table row in AGENTS.md is reported under AGENTS.md and its line', () => {
  const dir = sandbox({ ...base, 'CLAUDE.md': IMPORT, 'AGENTS.md': `# Agents\n\n${STALE_ROW}\n`, 'house.json': houseJson({}) });
  const f = findings(dir, 'drift', 'rules table');
  assert.equal(f.length, 1);
  assert.equal(f[0].path, 'AGENTS.md');
  assert.equal(f[0].line, 3);
});

test('agents import: the same row is not scanned when CLAUDE.md does not import AGENTS.md', () => {
  const dir = sandbox({ ...base, 'CLAUDE.md': NO_IMPORT, 'AGENTS.md': `# Agents\n\n${STALE_ROW}\n`, 'house.json': houseJson({}) });
  assert.equal(findings(dir, 'drift', 'rules table').length, 0);
});

test('agents import: a TODO line in AGENTS.md is reported under AGENTS.md and its line', () => {
  const dir = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': '# Agents\n\nTODO: fill in\n', 'house.json': houseJson({}) });
  const f = findings(dir, 'todo', 'todo');
  assert.equal(f.length, 1);
  assert.equal(f[0].path, 'AGENTS.md');
  assert.equal(f[0].line, 3);
});

test('agents import: a TODO line in AGENTS.md is not scanned without the import', () => {
  const dir = sandbox({ 'CLAUDE.md': NO_IMPORT, 'AGENTS.md': '# Agents\n\nTODO: fill in\n', 'house.json': houseJson({}) });
  assert.equal(findings(dir, 'todo', 'todo').length, 0);
});

test('agents import: lines in AGENTS.md count toward the CLAUDE.md budget and the warning names both files', () => {
  const dir = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': `${lines(30).join('\n')}\n`, 'house.json': withLimits({ 'CLAUDE.md': 20 }) });
  const w = lengthWarnings(dir);
  assert.equal(w.length, 1);
  assert.match(w[0].message, /over the 20-line limit/);
  assert.match(w[0].message, /30 in AGENTS\.md outside the house-managed block/);
});

test('agents import: the same AGENTS.md is not counted without the import', () => {
  const dir = sandbox({ 'CLAUDE.md': NO_IMPORT, 'AGENTS.md': `${lines(30).join('\n')}\n`, 'house.json': withLimits({ 'CLAUDE.md': 20 }) });
  assert.equal(lengthWarnings(dir).length, 0);
});

test('agents import: the managed block is not counted, and an AGENTS.md limit of its own is not double-reported', () => {
  const agents = `${lines(5).join('\n')}\n\n${block(...lines(60))}\n`;
  const small = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': 20 }) });
  assert.equal(lengthWarnings(small).length, 0, 'a 60-line block must not count against CLAUDE.md');
  const bigger = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': `${lines(30).join('\n')}\n\n${block(...lines(60))}\n`, 'house.json': withLimits({ 'CLAUDE.md': 20 }) });
  assert.match(lengthWarnings(bigger)[0].message, /31 in AGENTS\.md outside the house-managed block/, 'own lines count, block lines do not');
  const own = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': `${lines(30).join('\n')}\n`, 'house.json': withLimits({ 'CLAUDE.md': 20, 'AGENTS.md': 100 }) });
  assert.equal(lengthWarnings(own).length, 0, 'an AGENTS.md with its own limit is measured there');
  const over = parsed(sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': `${lines(30).join('\n')}\n`, 'house.json': withLimits({ 'CLAUDE.md': 20, 'AGENTS.md': 10 }) }), 'lengths');
  assert.equal(over.findings.filter((f) => f.path === 'AGENTS.md').length, 1, 'the AGENTS.md entry still fires');
  assert.equal(over.warnings.filter((w) => w.path === 'CLAUDE.md').length, 0);
});

test('agents import: a lengthLimits entry on AGENTS.md measures lines and bytes outside the managed block', () => {
  // #883: the block is generated, so it is left out of the AGENTS.md entry as
  // it is left out of the CLAUDE.md budget. 5 own lines plus a blank line is 6
  // lines and 41 bytes; the 60-line block would put both far over.
  const agentsFindings = (agents, entry) => parsed(sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': 20, 'AGENTS.md': entry }) }), 'lengths')
    .findings.filter((f) => f.path === 'AGENTS.md');
  const withBlock = `${lines(5).join('\n')}\n\n${block(...lines(60))}\n`;
  assert.equal(agentsFindings(withBlock, { lines: 10, bytes: 100 }).length, 0, 'the block must not count against the AGENTS.md entry');
  const over = agentsFindings(withBlock, { lines: 5, bytes: 40 });
  assert.equal(over.length, 1, 'own lines over the entry still fire');
  assert.match(over[0].message, /6 lines \(limit 5\), 41 bytes \(limit 40\) outside the house-managed block/);
  assert.equal(agentsFindings(`${lines(30).join('\n')}\n`, 10).length, 1, 'with no block the whole file is measured');
});

test('agents import: a glob limit that covers AGENTS.md measures it once, as an exact key does', () => {
  const files = { 'CLAUDE.md': IMPORT, 'AGENTS.md': `${lines(30).join('\n')}\n` };
  const roomy = parsed(sandbox({ ...files, 'house.json': withLimits({ 'CLAUDE.md': 20, '*.md': 100 }) }), 'lengths');
  assert.equal(roomy.warnings.filter((w) => w.path === 'CLAUDE.md').length, 0, 'the glob measures AGENTS.md, so CLAUDE.md does not count it');
  const tight = parsed(sandbox({ ...files, 'house.json': withLimits({ 'CLAUDE.md': 20, '*.md': 10 }) }), 'lengths');
  assert.equal(tight.findings.filter((f) => f.path === 'AGENTS.md').length, 1, 'the glob still fires on AGENTS.md');
  assert.equal(tight.warnings.filter((w) => w.path === 'CLAUDE.md').length, 0);
});

test('agents import: an AGENTS.md entry that measures nothing, or an untracked AGENTS.md, still counts toward CLAUDE.md', () => {
  // #883: an entry with neither lines nor bytes, or a file git does not track,
  // is skipped by the per-file loop, so it must not take AGENTS.md off the
  // CLAUDE.md budget either. The numeric entry is the control that does.
  const agents = `${lines(30).join('\n')}\n`;
  for (const [name, entry] of [['empty entry', {}], ['typo entry', { line: 100 }]]) {
    const w = lengthWarnings(sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': 20, 'AGENTS.md': entry }) }));
    assert.equal(w.length, 1, `${name}: AGENTS.md must be counted once`);
    assert.match(w[0].message, /30 in AGENTS\.md outside the house-managed block/, name);
  }
  const untracked = sandbox({ 'CLAUDE.md': IMPORT, 'house.json': withLimits({ 'CLAUDE.md': 20, 'AGENTS.md': 100 }) });
  writeUntracked(untracked, { 'AGENTS.md': agents });
  const w = lengthWarnings(untracked);
  assert.equal(w.length, 1, 'an untracked AGENTS.md has no per-file limit, so CLAUDE.md counts it');
  assert.match(w[0].message, /30 in AGENTS\.md outside the house-managed block/);
  const measured = parsed(sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': 20, 'AGENTS.md': 10 }) }), 'lengths');
  assert.equal(measured.warnings.filter((x) => x.path === 'CLAUDE.md').length, 0, 'a numeric entry measures it there');
});

test('agents import: a TODO or stale row inside the managed block is not reported', () => {
  // The same two lines outside the block are the positive control: they are reported.
  const agents = `# Agents\n\nTODO: mine\n${STALE_ROW}\n\n${block('TODO: generated', STALE_ROW)}\n`;
  const dir = sandbox({ ...base, 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': houseJson({}) });
  assert.deepEqual(findings(dir, 'todo', 'todo').map((f) => f.line), [3]);
  assert.deepEqual(findings(dir, 'drift', 'rules table').map((f) => f.line), [4]);
});

test('agents import: the dot-slash form imports, and a fence or code span does not', () => {
  const agents = '# Agents\n\nTODO: x\n';
  const dotSlash = sandbox({ 'CLAUDE.md': '# Repo\n\n@./AGENTS.md\n', 'AGENTS.md': agents, 'house.json': houseJson({}) });
  assert.equal(findings(dotSlash, 'todo', 'todo').length, 1);
  const quoted = sandbox({ 'CLAUDE.md': '# Repo\n\nWrite `@AGENTS.md` to import.\n\n```\n@AGENTS.md\n```\n', 'AGENTS.md': agents, 'house.json': houseJson({}) });
  assert.equal(findings(quoted, 'todo', 'todo').length, 0);
});

// #962: bytes are measured over the same lines as the line count.
const sizeInfo = (dir) => parsed(dir, 'lengths').info.filter((x) => x.path === 'CLAUDE.md').map((x) => x.message);

test('agents import #962: bytes count CLAUDE.md plus AGENTS.md, and the warning splits them', () => {
  // IMPORT is 18 bytes and the AGENTS.md line 1000, final newlines not counted.
  const agents = `${'x'.repeat(1000)}\n`;
  const at = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': { bytes: 1018 } }) });
  assert.deepEqual(lengthWarnings(at), []);
  const over = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': { bytes: 1017 } }) });
  assert.match(lengthWarnings(over)[0].message, /^1018 bytes \(CLAUDE\.md 18 plus 1000 in AGENTS\.md outside the house-managed block, which CLAUDE\.md imports\) over the 1017-byte limit\./);
});

test('agents import #962: a large managed block does not count toward the byte limit, and its size is printed', () => {
  const managed = block('y'.repeat(5000));
  const dir = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': `Mine.\n${managed}\n`, 'house.json': withLimits({ 'CLAUDE.md': 10 }) });
  assert.deepEqual(lengthWarnings(dir), []);
  assert.deepEqual(sizeInfo(dir), [`4 of 10 lines, 23 of 1000 bytes; the house-managed block in AGENTS.md is ${managed.length} bytes`]);
});

test('agents import #962: an AGENTS.md with its own entry is left out of the CLAUDE.md bytes', () => {
  const agents = `${'x'.repeat(2000)}\n`;
  const counted = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': 10 }) });
  assert.equal(lengthWarnings(counted).length, 1, 'control: without its own entry it is counted');
  const own = sandbox({ 'CLAUDE.md': IMPORT, 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': 10, 'AGENTS.md': 100 }) });
  assert.deepEqual(lengthWarnings(own), []);
  assert.deepEqual(sizeInfo(own), ['3 of 10 lines, 18 of 1000 bytes']);
});

test('agents import #962: a CLAUDE.md that is a link to AGENTS.md leaves the managed block out of its count', () => {
  const managed = block('y'.repeat(5000));
  const linked = (agents) => {
    const dir = sandbox({ 'AGENTS.md': agents, 'house.json': withLimits({ 'CLAUDE.md': 10 }) });
    symlinkSync('AGENTS.md', join(dir, 'CLAUDE.md'));
    return dir;
  };
  const dir = linked(`Mine.\n${managed}\n`);
  assert.deepEqual(lengthWarnings(dir), []);
  assert.deepEqual(sizeInfo(dir), [`1 of 10 lines, 5 of 1000 bytes; the house-managed block in CLAUDE.md is ${managed.length} bytes`]);
  const unmarked = linked(`Mine.\n${'y'.repeat(5000)}\n`);
  assert.match(lengthWarnings(unmarked)[0].message, /^5006 bytes over the 1000-byte limit/, 'control: without the markers the same text is counted in full');
});
