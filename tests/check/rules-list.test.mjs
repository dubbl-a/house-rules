// ADR 0021: render writes .claude/rules/house/all-rules.md, a list of rule
// headings with no `paths:`, so it loads in every session. It is not a rule
// file, so the checker exempts it from the rule-file checks, but only where the
// lock records it as that generated list: the same file written by hand, or
// any other rule with no `paths:`, still fails.

import '../tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sandbox, run, houseJson, CHECK_SRC } from './helpers.mjs';

const LIST = '.claude/rules/house/all-rules.md';
// A heading with a backticked token that names nothing here: an anchor check
// would fail it, and the list is not a rule that anchors anything.
const LIST_BODY = [
  '<!-- house-managed v0.1.0 generated=rules-list DO NOT EDIT: house render writes this list from the rule files beside it; "rulesList": false in house.json turns it off -->',
  'Each line is a rule this repo follows. The full text is in `.claude/rules/house/`.',
  '',
  '### big.md',
  '- Keep `src/nowhere.ts` out of the build',
  '- Write the thing',
  '',
].join('\n');

function bodyHash(raw) {
  return createHash('sha256').update(raw.slice(raw.indexOf('\n') + 1), 'utf8').digest('hex');
}

// A real rule with `paths:`, an Anchor and a Don't, at `lines` body lines.
function bigRule(lines) {
  const body = ['# Big', '', '## Write the thing', 'Anchor: none (because fixture)', '', '## Don\'t', 'Anchor: none (because fixture)'];
  while (body.length < lines) body.push('Filler.');
  return `---\npaths:\n  - "src/**"\n---\n${body.join('\n')}\n`;
}

function repo({ entry = { kind: 'rules-list' }, list = LIST_BODY, extra = {}, house = {} } = {}) {
  const lock = { files: entry === null ? [] : [{ path: LIST, module: '_render', source: 'rules-list', ...entry, bodySha256: bodyHash(list) }] };
  return sandbox({
    'house.json': houseJson({ ratchet: { 'coload:bytes': 100000 }, ...house }),
    '.house/lock.json': JSON.stringify(lock, null, 2),
    'src/a.ts': 'export const a = 1;\n',
    '.claude/rules/house/big.md': bigRule(396),
    [LIST]: list,
    ...extra,
  });
}

test('the generated list passes drift, shape, tamper and coload, and adds nothing to a co-load sum', () => {
  const dir = repo();
  const { code, out } = run(dir, ['--only=drift,shape,tamper,coload']);
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /src\/nowhere\.ts/, 'its tokens are not anchors');
  // 396 + the list's 6 lines would be over the default 400; the list is not counted.
  const json = run(dir, ['--only=coload', '--json']).json;
  assert.deepEqual(json.coloadWorst.rules.map((r) => r.file), ['.claude/rules/house/big.md']);
  assert.match(out, /all-rules\.md .*loads in every session.*not counted/);
});

test('the same file is a rule like any other when the lock does not record it as the generated list', () => {
  for (const entry of [null, {}, { kind: 'block' }]) {
    const dir = repo({ entry });
    const { code, out } = run(dir, ['--only=drift,shape,coload']);
    assert.equal(code, 1, `${JSON.stringify(entry)}\n${out}`);
    assert.match(out, /all-rules\.md:1 \[always-on rule\] no `paths:` frontmatter/);
    assert.match(out, /all-rules\.md \[shape\] missing required `## Don't` section/);
    assert.match(out, /\[coload\] co-load 402 lines > 400/);
    assert.match(out, /src\/nowhere\.ts/, 'its tokens are checked as anchors');
  }
});

test('a hand-written rule with no paths: still fails beside the generated list', () => {
  const dir = repo({ extra: { '.claude/rules/mine.md': '# Mine\n\nAlways do the thing.\n' } });
  const { code, out } = run(dir, ['--only=drift']);
  assert.equal(code, 1, out);
  assert.match(out, /\.claude\/rules\/mine\.md:1 \[always-on rule\]/);
  assert.doesNotMatch(out, /all-rules\.md:1 \[always-on rule\]/);
});

test('a hand edit to the generated list is tamper', () => {
  const dir = repo();
  writeFileSync(join(dir, LIST), `${LIST_BODY}- A rule nobody rendered\n`);
  const { code, out } = run(dir, ['--only=tamper']);
  assert.equal(code, 1, out);
  assert.match(out, /all-rules\.md \[tamper\] .*no longer matches its managed source/);
});

// The adopter cannot trim a generated list, so a length limit that covers the
// vendored rules does not hold it; it does hold a rule file written by hand.
test('lengths: the generated list is not held to the vendored-rule limit, a hand-written rule over it still fails', () => {
  const longList = `${LIST_BODY}${Array.from({ length: 450 }, (_, i) => `- Rule ${i + 1}`).join('\n')}\n`;
  const house = { modules: { docs: { enabled: true, config: { lengthLimits: { '.claude/rules/house/*.md': 420 } } } } };
  const mine = `---\npaths:\n  - "src/**"\n---\n${'Line.\n'.repeat(430)}`;
  const dir = repo({ list: longList, house, extra: { '.claude/rules/house/mine.md': mine } });
  const { code, out } = run(dir, ['--only=lengths']);
  assert.equal(code, 1, out);
  assert.match(out, /\.claude\/rules\/house\/mine\.md \[length\] 430 lines \(limit 420\)/);
  assert.doesNotMatch(out, /all-rules\.md \[(length|headroom)\]/, 'the list is neither failed nor measured against the limit');

  const handWritten = repo({ entry: null, list: longList, house });
  const r = run(handWritten, ['--only=lengths']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /all-rules\.md \[length\] 456 lines \(limit 420\)/, 'the same file unrecorded is a rule like any other');
});

// ADR 0030: render shortens the list where CLAUDE.md imports AGENTS.md, and
// the checker reads AGENTS.md there, so the two must decide "imports" alike.
test('the CLAUDE.md import test is textually identical in the house CLI and check.mjs', () => {
  const cli = readFileSync(join(dirname(CHECK_SRC), '..', 'scripts', 'house'), 'utf8');
  const chk = readFileSync(CHECK_SRC, 'utf8');
  const pick = (src) => { const m = src.match(/^function claudeImportsAgents\(repoRoot\) \{\n[^]*?\n\}$/m); assert.ok(m, 'missing claudeImportsAgents'); return m[0]; };
  assert.equal(pick(cli), pick(chk));
});

test('manifest: "rulesList" takes true or false and nothing else', () => {
  for (const v of [true, false]) {
    const { code, out } = run(sandbox({ 'house.json': houseJson({ rulesList: v }) }), ['--only=manifest']);
    assert.equal(code, 0, out);
  }
  const { code, out } = run(sandbox({ 'house.json': houseJson({ rulesList: 'off' }) }), ['--only=manifest']);
  assert.equal(code, 1, out);
  assert.match(out, /`rulesList` must be true or false/);
});
