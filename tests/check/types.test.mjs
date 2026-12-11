// The types family (#691): advisory only, and silent unless the repo opted in
// with modules.engineering.config.typecheckJs true. The suppression directives
// are built by concatenation so this file never carries one verbatim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sandbox, run, houseJson } from './helpers.mjs';

const IGNORE = `@ts-${'ignore'}`;
const EXPECT = `@ts-${'expect-error'}`;
const NOCHECK = `@ts-${'nocheck'}`;

const slot = (on) => houseJson({ modules: { engineering: { enabled: true, config: { typecheckJs: on } } } });
const OPTED_IN = { 'tsconfig.checkjs.json': '{}\n', '.house/typecheck-baseline.tsv': '# header\n3\tsrc/a.mjs\n2\tsrc/b.mjs\n' };

function types(files) {
  return typesIn(sandbox(files));
}
function typesIn(dir) {
  const r = run(dir, ['--only=types', '--json']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.json.findings, [], 'the types family never fails the run');
  const pick = (xs) => xs.filter((x) => x.family === 'types');
  return { warnings: pick(r.json.warnings), info: pick(r.json.info) };
}

test('types: typecheckJs off is silent, suppressions and all', () => {
  for (const house of [slot(false), slot('true'), houseJson()]) {
    const r = types({ 'house.json': house, 'src/a.mjs': `// ${IGNORE}\nexport const x = 1;\n` });
    assert.deepEqual([...r.warnings, ...r.info], [], house);
  }
});

test('types: typecheckJs on warns on a planted suppression (exit 0, warning), naming the count and the files with the most', () => {
  const dir = sandbox({
    'house.json': slot(true), ...OPTED_IN,
    'src/a.mjs': `// ${IGNORE}\nconst a = 1;\n/* ${EXPECT} */\nconst b = 2;\n`,
    'src/b.cjs': `// ${NOCHECK}\n`,
    'lib/c.js': `/** ${IGNORE} */\nconst c = 1;\n`,
    'lib/d.js': `// ${IGNORE}\n`,
    'scripts/house/vendored.mjs': `// ${IGNORE}\n// ${IGNORE}\n// ${IGNORE}\n`,
    'node_modules/x/index.js': `// ${IGNORE}\n`,
  });
  const text = run(dir, ['--only=types']);
  assert.equal(text.code, 0, text.out);
  assert.match(text.out, /^== types ==$/m);
  assert.match(text.out, /\[suppression\] .*\(warning\)$/m);
  const r = typesIn(dir);
  assert.equal(r.warnings.length, 1, JSON.stringify(r.warnings));
  assert.match(r.warnings[0].message, /^5 type suppression/, 'scripts/house and node_modules are not counted');
  assert.match(r.warnings[0].message, /; most in src\/a\.mjs \(2\), /, 'the file with the most comes first');
  assert.equal((r.warnings[0].message.match(/\(\d+\)/g) || []).length, 3, 'three files named');
});

test('types: typecheckJs on with no suppressions is free of that warning, and reports the baseline and JSDoc any as info', () => {
  const r = types({
    'house.json': slot(true), ...OPTED_IN,
    'src/a.mjs': '/** @param {any} x\n * @returns {Promise<any>} */\nexport function f(x) { return x; }\n// any in prose is not counted\n',
  });
  assert.deepEqual(r.warnings, []);
  assert.ok(r.info.some((i) => /5 baselined error\(s\) in 2 file\(s\)/.test(i.message)), JSON.stringify(r.info));
  assert.ok(r.info.some((i) => /^2 `any` in JSDoc types/.test(i.message)), JSON.stringify(r.info));
});

test('types: a suppression written as code or prose, not a comment directive, is not counted', () => {
  const r = types({ 'house.json': slot(true), ...OPTED_IN, 'src/a.mjs': `const s = '${IGNORE}';\n` });
  assert.deepEqual(r.warnings, []);
});

test('types: typecheckJs on with no tsconfig.checkjs.json or no baseline warns for each', () => {
  const r = types({ 'house.json': slot(true), 'src/a.mjs': 'export const x = 1;\n' });
  const msgs = r.warnings.map((w) => w.message).join('\n');
  assert.equal(r.warnings.length, 2, msgs);
  assert.match(msgs, /tsconfig\.checkjs\.json/);
  assert.match(msgs, /typecheck-baseline\.tsv/);
});
