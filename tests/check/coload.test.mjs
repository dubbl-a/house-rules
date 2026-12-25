import '../tmp-sandbox.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sandbox, run, houseJson, writeUntracked } from './helpers.mjs';

function linesOf(n) {
  return Array.from({ length: n }, (_, i) => `Line ${i + 1}.`).join('\n') + '\n';
}
function rule(paths, bodyLines) {
  return `---\npaths:\n${paths.map((p) => `  - "${p}"`).join('\n')}\n---\n\n${linesOf(bodyLines)}`;
}

test('coload: a path matched by rules summing under the ceiling passes', () => {
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': rule(['src/**'], 100),
    '.claude/rules/house/two.md': rule(['src/**'], 100),
    'house.json': houseJson(),
  });
  const { code, out } = run(dir, ['--only=coload']);
  assert.equal(code, 0, out); // 200 <= default 400
});

test('coload: a path matched by rules summing over the ceiling is a finding', () => {
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': rule(['src/**'], 200),
    '.claude/rules/house/two.md': rule(['src/**'], 200),
    '.claude/rules/house/three.md': rule(['src/**'], 200),
    'house.json': houseJson(),
  });
  const { code, out } = run(dir, ['--only=coload']);
  assert.equal(code, 1, out); // 600 > default 400
  assert.match(out, /\[coload\]/);
  assert.match(out, /src\/a\.ts/);
});

test('coload: a path matched by no rule at all is never a finding', () => {
  const dir = sandbox({
    'other/file.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': rule(['src/**'], 500),
    'house.json': houseJson(),
  });
  const { code } = run(dir, ['--only=coload']);
  assert.equal(code, 0);
});

test('coload: the byte total counts the body as written, comments included', () => {
  const body = '\n## Do it\n\n<!-- Anchor: a gate -->\n<!-- a note -->\n';
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': `---\npaths:\n  - "src/**"\n---\n${body}`,
    'house.json': houseJson(),
  });
  const { json, out } = run(dir, ['--only=coload', '--json']);
  assert.equal(json.coloadBytes.bytes, Buffer.byteLength(body), out);
});

test('coload: maxCoLoadLines is configurable', () => {
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': rule(['src/**'], 100),
    'house.json': houseJson({ modules: { docs: { enabled: true, config: { maxCoLoadLines: 50 } } } }),
  });
  const { code, out } = run(dir, ['--only=coload']);
  assert.equal(code, 1, out); // 100 > configured 50
});

test('coload: a bare filename glob matches at any depth', () => {
  const dir = sandbox({
    'brain/README.md': '# Brain\n',
    '.claude/rules/house/readme-rule.md': rule(['README.md'], 500),
    'house.json': houseJson({ modules: { docs: { enabled: true, config: { maxCoLoadLines: 100 } } } }),
  });
  const { code, out } = run(dir, ['--only=coload']);
  assert.equal(code, 1, out);
  assert.match(out, /brain\/README\.md/);
});

test('coload: --json reports coloadWorst even when the run passes', () => {
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': rule(['src/**'], 10),
    'house.json': houseJson(),
  });
  const { json } = run(dir, ['--only=coload', '--json']);
  assert.ok(json.coloadWorst);
  assert.equal(json.coloadWorst.path, 'src/a.ts');
});

// P12: the co-load sum must include the repo's OWN authored rules, and an
// always-on rule (no `paths:`) must count toward every path, not zero.
test('P12: an always-on repo rule counts toward every path (positive); scoping it removes that (negative)', () => {
  // positive control: a 500-line always-on non-house rule pushes an unrelated
  // tracked file over the default 400 ceiling.
  const dirOn = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/big.md': linesOf(500), // no frontmatter -> always-on
    'house.json': houseJson(),
  });
  const on = run(dirOn, ['--only=coload']);
  assert.equal(on.code, 1, on.out);
  assert.match(on.out, /\[coload\]/);
  assert.match(on.out, /big\.md/);
  // negative control: the SAME 500-line rule, but scoped to docs/**, does not
  // inflate src/a.ts (no docs file exists, so nothing goes over).
  const dirOff = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/big.md': rule(['docs/**'], 500),
    'house.json': houseJson(),
  });
  assert.equal(run(dirOff, ['--only=coload']).code, 0, 'a scoped rule must not inflate an unrelated path');
});

test('P12: a repo-authored non-house .claude/rules/*.md counts toward the co-load sum', () => {
  // A non-house authored rule (300) + a vendored house rule (300), both scoped
  // to src/**, sum over the ceiling. Before P12 only the house rule counted
  // (under the ceiling), hiding the real per-file load.
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/design.md': rule(['src/**'], 300),
    '.claude/rules/house/engineering.md': rule(['src/**'], 300),
    'house.json': houseJson(),
  });
  const { code, out } = run(dir, ['--only=coload']);
  assert.equal(code, 1, out);
  assert.match(out, /design\.md/);
  assert.match(out, /engineering\.md/);
});

// #19: only the single worst path was reported, so lowering a ceiling meant
// fixing one collision to discover the next. Each distinct over-budget rule
// set is now its own finding, with how many paths share it.
test('#19: each distinct over-budget rule set is one finding with its path count (positive); one set over many paths is one finding, not many (negative)', () => {
  const dir = sandbox({
    'src/a.ts': 'export const a = 1;\n', 'src/b.ts': 'export const b = 1;\n', 'docs/x.md': '# x\n',
    '.claude/rules/house/one.md': rule(['src/**'], 300),
    '.claude/rules/house/two.md': rule(['src/**'], 200),
    '.claude/rules/house/three.md': rule(['docs/**'], 600),
    'house.json': houseJson(),
  });
  const { code, out } = run(dir, ['--only=coload']);
  assert.equal(code, 1, out);
  const lines = out.split('\n').filter((l) => /\[coload\]/.test(l));
  assert.equal(lines.length, 2, `two rule sets, two findings:\n${out}`);
  const srcLine = lines.find((l) => /one\.md/.test(l));
  assert.match(srcLine, /2 path\(s\)/, 'src/a.ts and src/b.ts share one rule set');
  assert.match(srcLine, /two\.md/);
  const docLine = lines.find((l) => /three\.md/.test(l));
  assert.match(docLine, /docs\/x\.md/);
  assert.match(docLine, /1 path\(s\)/);
  assert.match(out, /coload-ceiling/, 'the finding names the resolution order and the deviation kind');
  // --json keeps the single-worst shape callers already read.
  const { json } = run(dir, ['--only=coload', '--json']);
  assert.equal(json.coloadWorst.path, 'docs/x.md', 'the 600-line docs rule set is the single worst');
  assert.ok(json.coloadWorst.sum >= 600, `sum ${json.coloadWorst.sum}`);
  assert.ok(Array.isArray(json.coloadWorst.rules));
});

// #566: --coload-floor lists every set at or above the floor, so the second
// worst is visible while the worst sits at or under the ceiling.
function twoSets() {
  return sandbox({
    'src/a.ts': 'export const x = 1;\n',
    'docs/b.md': '# B\n',
    // rule() adds one blank line, so these sum to exactly 300 and 200
    '.claude/rules/house/one.md': rule(['src/**'], 149),
    '.claude/rules/house/two.md': rule(['src/**'], 149),
    '.claude/rules/house/three.md': rule(['docs/**'], 99),
    '.claude/rules/house/four.md': rule(['docs/**'], 99),
    'house.json': houseJson(),
  });
}

test('coload: --coload-floor lists a set below the worst, in --json and in text', () => {
  const dir = twoSets();
  const { code, json } = run(dir, ['--only=coload', '--json', '--coload-floor=150']);
  assert.equal(code, 0); // both sets are under the 400 ceiling
  assert.deepEqual(json.coloadSets.map((s) => s.sum), [300, 200]);
  assert.equal(json.coloadSets[1].path, 'docs/b.md');
  assert.equal(json.coloadSets[1].paths, 1);
  assert.deepEqual(json.coloadSets[1].rules.map((r) => r.file).sort(), ['.claude/rules/house/four.md', '.claude/rules/house/three.md']);
  assert.equal(json.coloadWorst.sum, 300);
  const text = run(dir, ['--only=coload', '--coload-floor=150']);
  assert.match(text.out, /200 lines on 1 path\(s\), e\.g\. docs\/b\.md/);
});

test('coload: --coload-floor is inclusive and drops sets under it', () => {
  const dir = twoSets();
  assert.deepEqual(run(dir, ['--only=coload', '--json', '--coload-floor=200']).json.coloadSets.map((s) => s.sum), [300, 200]);
  assert.deepEqual(run(dir, ['--only=coload', '--json', '--coload-floor=201']).json.coloadSets.map((s) => s.sum), [300]);
});

test('coload: without the flag coloadSets holds only the sets over the ceiling and the text is unchanged', () => {
  const dir = twoSets();
  assert.deepEqual(run(dir, ['--only=coload', '--json']).json.coloadSets, []);
  assert.doesNotMatch(run(dir, ['--only=coload']).out, /e\.g\. docs\/b\.md/);
  const over = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': rule(['src/**'], 249),
    '.claude/rules/house/two.md': rule(['src/**'], 249),
    'house.json': houseJson(),
  });
  assert.deepEqual(run(over, ['--only=coload', '--json']).json.coloadSets.map((s) => s.sum), [500]);
});


// #664: a folded rule line keeps the line count while its words grow, so the
// worst co-load byte total is a record in `ratchet` beside the line ceiling.
// Render writes the record; the checker only reads it, so every case below
// also asserts house.json is byte-identical after the run.
function wideRule(paths, bodyLines, width) {
  return `---\npaths:\n${paths.map((p) => `  - "${p}"`).join('\n')}\n---\n\n${(`${'w'.repeat(width)}\n`).repeat(bodyLines)}`;
}
const BYTES_KEY = 'coload:bytes';
const LOCK = '{\n  "files": []\n}\n';
// Two rules of 1011 body bytes each on src/**: a 2022-byte set, 20 lines.
function bytesRepo(house, { lock = true, extra = {} } = {}) {
  return sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': wideRule(['src/**'], 10, 100),
    '.claude/rules/house/two.md': wideRule(['src/**'], 10, 100),
    'house.json': houseJson(house),
    ...(lock ? { '.house/lock.json': LOCK } : {}),
    ...extra,
  });
}
const houseText = (dir) => readFileSync(join(dir, 'house.json'), 'utf8');
// Runs the coload family and asserts the checker left house.json untouched.
function runReadOnly(dir, args = ['--only=coload']) {
  const before = houseText(dir);
  const res = run(dir, args);
  assert.equal(houseText(dir), before, 'the checker never writes house.json');
  return res;
}

test('coload #664: bytes over the record fail', () => {
  const { code, out } = runReadOnly(bytesRepo({ ratchet: { [BYTES_KEY]: 2000 } }));
  assert.equal(code, 1, out); // 2022 bytes > recorded 2000, 20 lines <= 400
  assert.match(out, /co-load 2022 bytes > the recorded 2000/);
});

test('coload #664: bytes at the record pass', () => {
  const { code, out } = runReadOnly(bytesRepo({ ratchet: { [BYTES_KEY]: 2022 } }));
  assert.equal(code, 0, out);
});

test('coload #664: bytes under the record pass and the record is not tightened', () => {
  const { code, out } = runReadOnly(bytesRepo({ ratchet: { [BYTES_KEY]: 5000 } }));
  assert.equal(code, 0, out);
});

test('coload #664: the over-record finding names every rule in the worst set with its bytes', () => {
  const { out } = runReadOnly(bytesRepo({ ratchet: { [BYTES_KEY]: 2000 } }));
  assert.match(out, /on 1 path\(s\), e\.g\. src\/a\.ts/);
  assert.match(out, /\.claude\/rules\/house\/one\.md \(1011\)/);
  assert.match(out, /\.claude\/rules\/house\/two\.md \(1011\)/);
});

test('coload #664: a missing record fails where render has run (lock.json present)', () => {
  const { code, out } = runReadOnly(bytesRepo({}));
  assert.equal(code, 1, out);
  assert.match(out, /coload:bytes.*missing or invalid.*house render --apply/);
});

test('coload #664: a missing record passes where render has never run (no lock.json)', () => {
  const { code, out } = runReadOnly(bytesRepo({}, { lock: false }));
  assert.equal(code, 0, out);
});

test('coload #664: a record of 0, a string, or 1.5 fails with lock.json', () => {
  for (const bad of [0, '2022', 1.5]) {
    const { code, out } = runReadOnly(bytesRepo({ ratchet: { [BYTES_KEY]: bad } }));
    assert.equal(code, 1, `${JSON.stringify(bad)}: ${out}`);
    assert.match(out, /missing or invalid/, JSON.stringify(bad));
  }
});

test('coload #664: no rule loading anywhere needs no record', () => {
  const dir = sandbox({ 'src/a.ts': 'export const x = 1;\n', 'house.json': houseJson(), '.house/lock.json': LOCK });
  const { code, out } = runReadOnly(dir);
  assert.equal(code, 0, out);
  assert.equal(run(dir, ['--only=coload', '--json']).json.coloadBytes, null);
});

const raiseRepo = (raise) => bytesRepo({ ratchet: { [BYTES_KEY]: 2000 }, ratchetRaises: [{ path: BYTES_KEY, from: 2000, to: 2100, why: 'fixture', decided: '2026-12-10', ...raise }] });

test('coload #664: a valid ratchetRaises entry lets growth through and leaves the record', () => {
  const { code, out } = runReadOnly(raiseRepo({}));
  assert.equal(code, 0, out);
});

test('coload #664: a ratchetRaises entry whose from does not match the record does not count', () => {
  const { code, out } = runReadOnly(raiseRepo({ from: 1500 }));
  assert.equal(code, 1, out);
});

test('coload #664: a ratchetRaises entry with a non-integer to does not count', () => {
  const { code, out } = runReadOnly(raiseRepo({ to: 2100.5 }));
  assert.equal(code, 1, out);
});

test('coload #664: a ratchetRaises entry whose to is below the live total does not count', () => {
  const { code, out } = runReadOnly(raiseRepo({ to: 2010 }));
  assert.equal(code, 1, out);
});

// One tracked rule records 1011; a second rule on disk is counted by a plain
// check when `git add -A` would stage it, and not when it is gitignored.
function oneRuleRepo(extra) {
  const dir = sandbox({
    'src/a.ts': 'export const x = 1;\n',
    '.claude/rules/house/one.md': wideRule(['src/**'], 10, 100),
    'house.json': houseJson({ ratchet: { [BYTES_KEY]: 1011 } }),
    '.house/lock.json': LOCK,
    ...extra,
  });
  writeUntracked(dir, { '.claude/rules/house/two.md': wideRule(['src/**'], 10, 100) });
  return dir;
}

test('coload #664: an untracked, non-ignored rule file counts toward a plain check', () => {
  const { code, out } = runReadOnly(oneRuleRepo({}));
  assert.equal(code, 1, out);
  assert.match(out, /co-load 2022 bytes > the recorded 1011/);
});

test('coload #664: a gitignored rule file does not count', () => {
  const { code, out } = runReadOnly(oneRuleRepo({ '.gitignore': '.claude/rules/house/two.md\n' }));
  assert.equal(code, 0, out);
});

test('coload #664: --json carries the worst byte set as coloadBytes', () => {
  const { json } = run(bytesRepo({ ratchet: { [BYTES_KEY]: 2022 } }), ['--only=coload', '--json']);
  assert.equal(json.coloadBytes.bytes, 2022);
  assert.equal(json.coloadBytes.recorded, 2022);
  assert.equal(json.coloadBytes.path, 'src/a.ts');
  assert.equal(json.coloadBytes.paths, 1);
  assert.deepEqual(json.coloadBytes.rules.map((r) => [r.file, r.bytes]), [['.claude/rules/house/one.md', 1011], ['.claude/rules/house/two.md', 1011]]);
});

// #729: a rule scoped with brace alternation loads on the files the braces
// name, as Claude Code reads it, so the co-load family counts it there.
const braceRules = (extra) => ({
  '.claude/rules/house/one.md': rule(['src/**/*.{ts,tsx}'], 200),
  '.claude/rules/house/two.md': rule(['src/**/*.{ts,tsx}'], 200),
  '.claude/rules/house/three.md': rule(['{src,lib}/**/*.{ts,tsx}'], 200),
  'house.json': houseJson(),
  ...extra,
});

test('coload #729: rules scoped with brace patterns count on a file the braces match (positive)', () => {
  const { code, out } = run(sandbox(braceRules({ 'src/a/b.tsx': 'export const x = 1;\n' })), ['--only=coload']);
  assert.equal(code, 1, out); // 600 > default 400
  assert.match(out, /\[coload\]/);
  assert.match(out, /src\/a\/b\.tsx/);
});

test('coload #729: the same rules do not count on a file the braces do not match (negative)', () => {
  const { code, out } = run(sandbox(braceRules({ 'src/a/b.css': 'a {}\n' })), ['--only=coload']);
  assert.equal(code, 0, out);
});

// #773: --coload-for=<path> prints the rules that load on one path and their sum.
test('coload #773: --coload-for names the rules matching a path and sums their lines', () => {
  const dir = twoSets();
  const text = run(dir, ['--coload-for=src/a.ts']);
  assert.equal(text.code, 0, text.out);
  assert.match(text.out, /\.claude\/rules\/house\/one\.md \(150\)/);
  assert.match(text.out, /\.claude\/rules\/house\/two\.md \(150\)/);
  assert.doesNotMatch(text.out, /three\.md|four\.md/);
  assert.match(text.out, /300 lines \(ceiling 400\)/);
  const { json } = run(dir, ['--coload-for=src/a.ts', '--json']);
  assert.equal(json.coloadFor.sum, 300);
  assert.equal(json.coloadFor.ceiling, 400);
  assert.deepEqual(json.coloadFor.rules.map((r) => r.file).sort(), ['.claude/rules/house/one.md', '.claude/rules/house/two.md']);
  // the same total the family computes for the set holding that path
  assert.equal(run(dir, ['--only=coload', '--json', '--coload-floor=1']).json.coloadSets.find((s) => s.path === 'src/a.ts').sum, json.coloadFor.sum);
});

test('coload #773: --coload-for on a path no rule matches prints zero lines and exits 0', () => {
  const { code, out, json } = run(twoSets(), ['--coload-for=README.md']);
  assert.equal(code, 0, out);
  assert.match(out, /no rule loads on README\.md/);
  assert.equal(run(twoSets(), ['--coload-for=README.md', '--json']).json.coloadFor.sum, 0);
  assert.equal(json, null);
});

test('coload #773: --coload-for refuses a missing argument and a path outside the repo', () => {
  const dir = twoSets();
  const none = run(dir, ['--coload-for']);
  assert.equal(none.code, 2, none.out);
  assert.match(none.out, /--coload-for needs a path/);
  const outside = run(dir, ['--coload-for=../elsewhere/x.ts']);
  assert.equal(outside.code, 2, outside.out);
  assert.match(outside.out, /outside the repo/);
  const abs = run(dir, ['--coload-for', join(dir, 'src/a.ts')]);
  assert.equal(abs.code, 0, abs.out);
  assert.match(abs.out, /300 lines/);
});

// #773 edges: a trailing slash names the file all the same, a directory is
// refused (the family matches files, so a directory would read as zero), and
// an absolute path through a symlinked parent is the repo's own file.
test('coload #773: --coload-for ignores a trailing slash and refuses a directory', () => {
  const dir = twoSets();
  const slash = run(dir, ['--coload-for=src/a.ts/', '--json']);
  assert.equal(slash.code, 0, slash.out);
  assert.equal(slash.json.coloadFor.path, 'src/a.ts');
  assert.equal(slash.json.coloadFor.sum, 300);
  for (const arg of ['src/', 'src', '.', './']) {
    const r = run(dir, [`--coload-for=${arg}`]);
    assert.equal(r.code, 2, `${arg}: ${r.out}`);
    assert.match(r.out, /is a directory/);
  }
});

test('coload #773: --coload-for resolves an absolute path given through a symlinked parent', () => {
  const dir = twoSets();
  const links = mkdtempSync(join(tmpdir(), 'house-link-'));
  symlinkSync(dir, join(links, 'repo'));
  const r = run(dir, ['--coload-for', join(links, 'repo', 'src/a.ts'), '--json']);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.json.coloadFor.path, 'src/a.ts');
  assert.equal(r.json.coloadFor.sum, 300);
});
