// Tests for scripts/check-shipped-words.mjs through its command line: the real
// tree against the committed record, and throwaway repos whose shipped text
// grows past, or shrinks under, the record.

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SCRIPT = join(ROOT, 'scripts', 'check-shipped-words.mjs');

const run = (args = []) => {
  const r = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

// Two rule files of 3 and 2 words, and a session-start text of 4.
function repo(record) {
  const dir = mkdtempSync(join(tmpdir(), 'shipped-words-'));
  for (const [mod, text] of [['a', 'one two\tthree\n'], ['b', '  four\n\nfive ']]) {
    mkdirSync(join(dir, 'plugins/house/modules', mod, 'rules'), { recursive: true });
    writeFileSync(join(dir, 'plugins/house/modules', mod, 'rules', `${mod}.md`), text);
  }
  mkdirSync(join(dir, 'plugins/house/orchestration'), { recursive: true });
  writeFileSync(join(dir, 'plugins/house/orchestration/ORCHESTRATION.md'), 'six seven eight nine\n');
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts/shipped-words.json'), JSON.stringify(record));
  return dir;
}
const raise = (over) => ({ text: 'rules', from: 4, to: 5, why: 'a new rule the package needs', decided: '2026-12-17', ...over });

test('the current tree passes against the committed record', () => {
  const r = run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /rules: \d+ words, record \d+/);
});

test('a fixture at its record passes', () => {
  const r = run(['--repo', repo({ rules: 5, orchestration: 4, raises: [] })]);
  assert.equal(r.code, 0, r.out);
});

// Claude Code drops a comment on a line of its own, so no session pays for it.
test('a comment line in a rule file adds no words, and text on a normal line does', () => {
  const dir = repo({ rules: 5, orchestration: 4, raises: [] });
  const file = join(dir, 'plugins/house/modules/a/rules/a.md');
  writeFileSync(file, 'one two\tthree\n<!-- Anchor: none of these count -->\r\n<!-- source: nor these -->\n');
  const r = run(['--repo', dir]);
  assert.equal(r.code, 0, r.out);
  writeFileSync(file, 'one two\tthree <!-- these count -->\n');
  const grown = run(['--repo', dir]);
  assert.equal(grown.code, 1, grown.out);
  assert.match(grown.out, /rules: 9 words, over the record of 5/);
});

test('growth past the record with no raise fails and names both fixes', () => {
  const r = run(['--repo', repo({ rules: 4, orchestration: 4, raises: [] })]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /rules: 5 words, over the record of 4/);
  assert.match(r.out, /Cut text.*or add a raise/s);
});

test('growth covered by a valid raise passes', () => {
  const r = run(['--repo', repo({ rules: 4, orchestration: 4, raises: [raise()] })]);
  assert.equal(r.code, 0, r.out);
});

test('a raise with no why, a stale from, a short to, or the wrong text does not cover growth', () => {
  for (const bad of [{ why: '' }, { from: 3 }, { to: 4 }, { text: 'orchestration' }, { decided: 'today' }]) {
    const r = run(['--repo', repo({ rules: 4, orchestration: 4, raises: [raise(bad)] })]);
    assert.equal(r.code, 1, `${JSON.stringify(bad)}: ${r.out}`);
  }
});

test('shrinking under the record without lowering it fails and says to lower it', () => {
  const r = run(['--repo', repo({ rules: 5, orchestration: 9, raises: [] })]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /orchestration: 4 words, under the record of 9.*set "orchestration" to 4/s);
});

test('a missing or non-integer record fails', () => {
  const r = run(['--repo', repo({ rules: '5', raises: [] })]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /"rules" must be a non-negative integer/);
});
