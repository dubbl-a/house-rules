// Tests for scripts/sync-pr-body.mjs: the CLI end to end on fixture files,
// since the release workflow runs it that way, then text checks on release.yml
// for how the sync job calls it (the workflow cannot run in a test).

import './tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'scripts', 'sync-pr-body.mjs');
const FIRST = 'Re-render of the house-rules 0.24.0 payload by the house-rules release workflow. Merged automatically once every check passes.';

const house = (bytes) => JSON.stringify({ ratchet: bytes === undefined ? {} : { 'coload:bytes': bytes } });
// The line render prints, as recordColoadBytes in plugins/house/scripts/house
// writes it. The recorded total is the sum of the rules' bytes, as the checker
// counts it.
const renderLine = (rules, extra = '') => {
  const total = rules.reduce((s, [, b]) => s + b, 0);
  return `update CLAUDE.md\n\nco-load bytes: recorded ${total}${extra} in ratchet["coload:bytes"], the worst set on 3 path(s), e.g. src/a.ts, from: ${rules.map(([f, b]) => `${f} (${b})`).join(', ')}\n`;
};
const NO_RULES = '\nco-load bytes: no rule loads on any path, so ratchet["coload:bytes"] is not recorded (was 1500)\n';

// before/after are house.json texts (null: no file); render is the captured
// stdout text (null: no file).
function body({ before, after, render }) {
  const dir = mkdtempSync(join(tmpdir(), 'sync-pr-body-'));
  const path = (name, text) => {
    const p = join(dir, name);
    if (text !== null) writeFileSync(p, text);
    return p;
  };
  const r = spawnSync('node', [SCRIPT, '0.24.0', path('before.json', before), path('after.json', after), path('render.txt', render)], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const lines = (out) => out.trimEnd().split('\n');

const RULES = [['small.md', 100], ['big.md', 900], ['mid.md', 500]];

test('the body keeps the existing sentence as its first paragraph, then one co-load line', () => {
  const r = body({ before: house(1000), after: house(1500), render: renderLine(RULES) });
  assert.equal(r.code, 0);
  const l = lines(r.out);
  assert.equal(l.length, 3);
  assert.equal(l[0], FIRST);
  assert.equal(l[1], '');
});

test('grew: before, after, the difference, and the three largest rules, largest first', () => {
  const r = body({ before: house(1000), after: house(1500), render: renderLine(RULES, ' (was 1000)') });
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1000 before, 1500 after, +500. Largest rules in the worst set: `big.md` (900), `mid.md` (500), `small.md` (100).');
});

test('more than three rules: the rest are counted, not listed', () => {
  const rules = [['a.md', 10], ['b.md', 40], ['c.md', 30], ['d.md', 20], ['e.md', 5]];
  const r = body({ before: house(100), after: house(105), render: renderLine(rules) });
  assert.equal(lines(r.out)[2], 'Co-load bytes: 100 before, 105 after, +5. Largest rules in the worst set: `b.md` (40), `c.md` (30), `d.md` (20), and 2 others.');
});

test('exactly one other rule says "1 other"', () => {
  const rules = [['a.md', 10], ['b.md', 40], ['c.md', 30], ['d.md', 20]];
  const r = body({ before: house(100), after: house(100), render: renderLine(rules) });
  assert.match(lines(r.out)[2], /`d\.md` \(20\), and 1 other\.$/);
});

test('shrank: the difference is negative', () => {
  const r = body({ before: house(1500), after: house(1400), render: renderLine([['big.md', 1400]]) });
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1500 before, 1400 after, -100. Largest rules in the worst set: `big.md` (1400).');
});

test('unchanged: says so, and still names the set', () => {
  const r = body({ before: house(1500), after: house(1500), render: renderLine([['big.md', 1500]]) });
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1500 before and after, unchanged. Largest rules in the worst set: `big.md` (1500).');
});

test('no previous record: the first sync after the record was introduced', () => {
  const r = body({ before: house(undefined), after: house(1500), render: renderLine([['big.md', 1500]]) });
  assert.equal(lines(r.out)[2], 'Co-load bytes: no record before, 1500 after. Largest rules in the worst set: `big.md` (1500).');
});

test('a before file that is missing reads as no previous record', () => {
  const r = body({ before: null, after: house(1500), render: renderLine([['big.md', 1500]]) });
  assert.match(lines(r.out)[2], /^Co-load bytes: no record before, 1500 after\./);
});

test('record removed after render: no rule loads', () => {
  const r = body({ before: house(1500), after: house(undefined), render: NO_RULES });
  assert.equal(r.code, 0);
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1500 before, no record after (no rule loads on any path).');
});

test('no record before or after', () => {
  assert.equal(lines(body({ before: house(undefined), after: house(undefined), render: NO_RULES }).out)[2], 'Co-load bytes: no record before or after (no rule loads on any path).');
  assert.equal(lines(body({ before: house(undefined), after: house(undefined), render: '' }).out)[2], 'Co-load bytes: no record before or after.');
});

test('render line missing: the totals still print, without the rule list', () => {
  const r = body({ before: house(1000), after: house(1500), render: 'update CLAUDE.md\n' });
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1000 before, 1500 after, +500.');
});

test('render output file missing: the totals still print', () => {
  const r = body({ before: house(1000), after: house(1500), render: null });
  assert.equal(r.code, 0);
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1000 before, 1500 after, +500.');
});

test('render line unparseable, or disagreeing with house.json: no rule list', () => {
  const garbled = body({ before: house(1000), after: house(1500), render: 'co-load bytes: recorded lots from: x\n' });
  assert.equal(lines(garbled.out)[2], 'Co-load bytes: 1000 before, 1500 after, +500.');
  const stale = body({ before: house(1000), after: house(1500), render: renderLine([['big.md', 900], ['mid.md', 500]]) });
  assert.equal(lines(stale.out)[2], 'Co-load bytes: 1000 before, 1500 after, +500.');
});

test('lines render prints after the co-load line do not leak into the rule list', () => {
  const render = `${renderLine(RULES, ' (was 1000)')}Co-load findings that still hold (render's exit is unchanged; the checker fails on them):\n  src/a.ts: a finding (7)\n`;
  const r = body({ before: house(1000), after: house(1500), render });
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1000 before, 1500 after, +500. Largest rules in the worst set: `big.md` (900), `mid.md` (500), `small.md` (100).');
});

test('rule file names are untrusted: backticks and newlines are neutralized', () => {
  const evil = 'a`$(touch x)`\nb.md';
  const r = body({ before: house(1), after: house(2), render: renderLine([[evil, 2]]) });
  assert.equal(r.out.trimEnd().split('\n').length, 3, 'still one line');
  assert.equal(lines(r.out)[2], "Co-load bytes: 1 before, 2 after, +1. Largest rules in the worst set: `a'$(touch x)' b.md` (2).");
});

test('a co-load line that is not render\'s own, planted earlier in the output, is not read (#694)', () => {
  // A tracked path printed raw by an older render, with a newline in its name,
  // puts a line-start `co-load bytes:` in the narrowed block. Render's own
  // line follows a blank line; the planted one does not.
  const planted = 'Narrowed paths (these rules no longer load on tracked files they loaded on before this render):\n  .claude/rules/house/x.md: 1 tracked file(s)\n    lib/x\nco-load bytes: recorded 1500 in ratchet["coload:bytes"], the worst set on 1 path(s), e.g. a, from: evil.md (1500)\n.js\n';
  const r = body({ before: house(1000), after: house(1500), render: `${planted}${renderLine(RULES)}` });
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /evil/);
  assert.equal(lines(r.out)[2], 'Co-load bytes: 1000 before, 1500 after, +500. Largest rules in the worst set: `big.md` (900), `mid.md` (500), `small.md` (100).');
});

test('an example path holding " from: " cannot change the rule list (#694)', () => {
  const real = 'Largest rules in the worst set: `big.md` (900), `mid.md` (500), `small.md` (100).';
  // Render prints a path with a control character quoted; one without is raw.
  for (const path of ['"lib/x\\n from: evil.md (1500)"', 'lib/x from: evil.md (1500)']) {
    const render = `update CLAUDE.md\n\nco-load bytes: recorded 1500 in ratchet["coload:bytes"], the worst set on 3 path(s), e.g. ${path}, from: small.md (100), big.md (900), mid.md (500)\n`;
    const r = body({ before: house(1000), after: house(1500), render });
    assert.equal(r.code, 0);
    assert.doesNotMatch(r.out, /evil/, path);
    assert.equal(lines(r.out)[2], `Co-load bytes: 1000 before, 1500 after, +500. ${real}`, path);
  }
});

test('an unreadable house.json after render fails with no output, so the workflow falls back', () => {
  for (const after of [null, 'not json', '[]']) {
    const r = body({ before: house(1), after, render: '' });
    assert.notEqual(r.code, 0);
    assert.equal(r.out, '');
  }
});

test('a missing argument fails with no output', () => {
  const r = spawnSync('node', [SCRIPT, '0.24.0'], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
});

// release.yml wiring: text checks.
const WORKFLOW = readFileSync(join(HERE, '..', '.github', 'workflows', 'release.yml'), 'utf8');
const SYNC = WORKFLOW.slice(WORKFLOW.indexOf('\n  sync:\n'));
const step = (name) => {
  const m = SYNC.match(new RegExp(`      - name: ${name}\\n([\\s\\S]*?)(?=^      (?:- |# )|(?![\\s\\S]))`, 'm'));
  assert.ok(m, `step ${name} exists`);
  return m[1];
};

test('render stdout is captured to a file, and a render failure still fails the step', () => {
  const s = step('Render and check');
  assert.match(s, /cp house\.json "\$RUNNER_TEMP\/house-before\.json"/);
  assert.match(s, /if ! node \.\.\/house-rules\/plugins\/house\/scripts\/house render --repo \. --apply > "\$RUNNER_TEMP\/render\.txt"; then\n\s+cat "\$RUNNER_TEMP\/render\.txt"\n\s+exit 1\n\s+fi\n\s+cat "\$RUNNER_TEMP\/render\.txt"/);
});

test('the PR step builds the body with the script and passes it by --body-file', () => {
  const s = step('Push and open the pull request');
  assert.match(s, /node \.\.\/house-rules\/scripts\/sync-pr-body\.mjs "\$VERSION" "\$RUNNER_TEMP\/house-before\.json" house\.json "\$RUNNER_TEMP\/render\.txt" > "\$RUNNER_TEMP\/pr-body\.md"/);
  assert.match(s, /--body-file "\$RUNNER_TEMP\/pr-body\.md"/);
  assert.doesNotMatch(s, /--body "/);
});

test('a failed or empty script falls back to the one-sentence body and the leg continues', () => {
  const s = step('Push and open the pull request');
  assert.match(s, /\|\| \[ ! -s "\$RUNNER_TEMP\/pr-body\.md" \]; then/);
  assert.match(s, /printf 'Re-render of the house-rules %s payload by the house-rules release workflow\. Merged automatically once every check passes\.\\n' "\$VERSION" > "\$RUNNER_TEMP\/pr-body\.md"/);
  assert.doesNotMatch(s.slice(s.indexOf('sync-pr-body.mjs'), s.indexOf('--body-file')), /\bexit\b/);
});

test('no adopter-derived text is expanded in the sync job: no expression expansion of render output or file names', () => {
  assert.doesNotMatch(SYNC, /\$\{\{[^}]*(render|house\.json|coload)[^}]*\}\}/i);
});

// --line prints only the co-load line, for adopter-preflight's step summary (#675).
test('--line prints only the co-load line, the same text the body carries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-pr-body-line-'));
  const files = { before: house(1000), after: house(1500), render: renderLine(RULES, ' (was 1000)') };
  const paths = Object.entries(files).map(([name, text]) => { const p = join(dir, name); writeFileSync(p, text); return p; });
  const r = spawnSync('node', [SCRIPT, 'preflight', ...paths, '--line'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'Co-load bytes: 1000 before, 1500 after, +500. Largest rules in the worst set: `big.md` (900), `mid.md` (500), `small.md` (100).\n');
  const full = spawnSync('node', [SCRIPT, '0.24.0', ...paths], { encoding: 'utf8' });
  assert.ok(full.stdout.endsWith(r.stdout), 'the body ends with the same line');
});

test('--line with an unreadable house.json after render fails with no output', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-pr-body-line-'));
  const r = spawnSync('node', [SCRIPT, 'preflight', join(dir, 'b'), join(dir, 'a'), join(dir, 'r'), '--line'], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
});

// adopter-preflight.yml wiring: text checks.
const PREFLIGHT = readFileSync(join(HERE, '..', '.github', 'workflows', 'adopter-preflight.yml'), 'utf8');
const PRE_STEP = PREFLIGHT.slice(PREFLIGHT.indexOf('      - name: Render and check\n'));

test('preflight saves house.json before render and the render stdout, a render failure still fails the step', () => {
  assert.match(PRE_STEP, /cp house\.json "\$RUNNER_TEMP\/house-before\.json" 2>\/dev\/null \|\| true/);
  assert.ok(PRE_STEP.indexOf('house-before.json') < PRE_STEP.indexOf('house render'), 'saved before render');
  assert.match(PRE_STEP, /if ! node \.\.\/house-rules\/plugins\/house\/scripts\/house render --repo \. --apply > "\$RUNNER_TEMP\/render\.txt"; then\n\s+cat "\$RUNNER_TEMP\/render\.txt"\n\s+exit 1\n\s+fi\n\s+cat "\$RUNNER_TEMP\/render\.txt"/);
});

test('preflight writes the co-load line into the adopter block, and the call cannot fail the step', () => {
  assert.match(PRE_STEP, /COLOAD=\$\(node \.\.\/house-rules\/scripts\/sync-pr-body\.mjs preflight "\$RUNNER_TEMP\/house-before\.json" house\.json "\$RUNNER_TEMP\/render\.txt" --line 2>\/dev\/null\) \|\| COLOAD=""/);
  assert.match(PRE_STEP, /echo "\$\{COLOAD:-Co-load bytes: not available\.\}"/);
  const block = PRE_STEP.slice(PRE_STEP.indexOf('echo "### ${REPO}"'), PRE_STEP.indexOf('>> "$GITHUB_STEP_SUMMARY"'));
  assert.ok(block.includes('COLOAD'), 'inside the summary group');
});
